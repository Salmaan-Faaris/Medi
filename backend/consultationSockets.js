import { randomUUID } from "node:crypto";
import cookieParser from "cookie-parser";
import { isObjectIdOrHexString } from "mongoose";
import { consultationAuth } from "./middlewares/auth.js";
import { ChatMessage } from "./models/chatMessageSchema.js";
import { Consultation } from "./models/consultationSchema.js";
import { activateConsultation } from "./utils/consultationAccess.js";

export function registerConsultationSockets(io) {
  const parseCookies = cookieParser();

  io.use((socket, next) => {
    const authenticate = consultationAuth(socket.handshake.auth.role);
    const reject = () => next(new Error("Please sign in to join the consultation."));
    if (!authenticate) return reject();

    parseCookies(socket.request, {}, (error) => {
      if (error) return reject();
      authenticate(socket.request, {}, (authError) => {
        if (authError) return reject();
        socket.data.user = socket.request.user;
        next();
      });
    });
  });

  io.on("connection", (socket) => {
    const { user } = socket.data;
    const userName = `${user.role === "Doctor" ? "Dr. " : ""}${user.firstName} ${user.lastName}`;
    let joining = false;

    const participants = () => Array.from(
      io.sockets.adapter.rooms.get(socket.data.roomId) ?? [],
      (id) => io.sockets.sockets.get(id)
    ).filter(Boolean);

    const counterpart = () => participants().find((participant) =>
      participant.id !== socket.id && participant.data.consultationId === socket.data.consultationId
    );

    const startVideo = () => {
      if (!socket.data.consultationId) return;
      const other = counterpart();
      if (!other) return;

      const senders = [socket, other].filter((participant) => participant.data.mediaReady);
      const initiator = senders.find((participant) => participant.data.user.role === "Doctor") ?? senders[0];
      if (!initiator) return;

      const receiver = initiator === socket ? other : socket;
      const call = { id: randomUUID(), initiatorId: initiator.id };
      initiator.data.call = receiver.data.call = call;
      receiver.emit("videoConnecting", { callId: call.id });
      initiator.emit("startCall", { callId: call.id });
    };

    socket.on("joinRoom", async (data, acknowledge) => {
      if (typeof acknowledge !== "function") return;
      const consultationId = data?.consultationId;
      if (!isObjectIdOrHexString(consultationId) || joining || socket.data.roomId) {
        return acknowledge({ error: "Invalid room join request." });
      }

      joining = true;
      try {
        const consultation = await activateConsultation(consultationId, user._id);
        if (!socket.connected) return;
        socket.data.roomId = consultation.roomId;

        if (participants().some((participant) => participant.data.user.role === user.role)) {
          return acknowledge({ error: "This consultation is already open in another tab or device." });
        }

        await socket.join(consultation.roomId);
        // A doctor may close the consultation while a participant is joining.
        const active = await Consultation.exists({ _id: consultationId, status: "Active" });
        if (!active || !socket.connected) {
          return acknowledge({ error: "This consultation is closed." });
        }

        socket.data.consultationId = consultationId;
        acknowledge({ ok: true });
        startVideo();
      } catch (error) {
        acknowledge({ error: error.statusCode ? error.message : "Could not join the consultation." });
      } finally {
        if (socket.data.roomId && !socket.data.consultationId) {
          await socket.leave(socket.data.roomId);
          delete socket.data.roomId;
        }
        joining = false;
      }
    });

    socket.on("mediaReady", () => {
      if (!socket.data.consultationId || socket.data.mediaReady) return;
      socket.data.mediaReady = true;
      startVideo();
    });
    socket.on("retryVideo", startVideo);

    const relay = (signalType, event) => (data) => {
      const { callId, signal } = data ?? {};
      const call = socket.data.call;
      if (!call || call.id !== callId || signal?.type !== signalType) return;
      if ((call.initiatorId === socket.id) !== (signalType === "offer")) return;

      const other = counterpart();
      if (other?.data.call?.id === callId) other.emit(event, { callId, signal });
    };

    socket.on("callUser", relay("offer", "incomingCall"));
    socket.on("answerCall", relay("answer", "callAccepted"));

    socket.on("chatMessage", async (data, acknowledge) => {
      if (typeof acknowledge !== "function") return;
      const message = data?.message;
      const { consultationId, roomId } = socket.data;
      if (!consultationId || typeof message !== "string" || !message.trim()) {
        return acknowledge({ error: "Enter a message after joining the consultation." });
      }

      try {
        const saved = await ChatMessage.create({
          consultationId,
          senderId: user._id,
          senderName: userName,
          senderRole: user.role,
          message: message.trim(),
        });
        io.to(roomId).emit("chatMessage", saved);
        acknowledge({ ok: true });
      } catch (error) {
        console.error("Error saving consultation chat message:", error);
        acknowledge({ error: "Could not send the message." });
      }
    });

    socket.on("disconnecting", () => {
      if (!socket.data.consultationId) return;
      const other = counterpart();
      if (!other) return;
      delete other.data.call;
      other.emit("userLeft");
    });
  });
}
