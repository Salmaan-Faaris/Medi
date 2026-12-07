import { useContext, useEffect, useRef, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import axios from "axios";
import { toast } from "react-toastify";
import { Context } from "../main";
import io from "socket.io-client";
import Peer from "simple-peer/simplepeer.min.js";
import { API_URL } from "../api";

const ROLE = "Doctor";
const LIST_PATH = "/consultations";

const captureErrors = {
    NotAllowedError: "Camera or microphone access was blocked. Allow access for this site in your browser, then retry.",
    NotReadableError: "The camera or microphone could not start. Close other tabs or apps using it, then retry.",
    AbortError: "The camera or microphone stopped while starting. Close other apps using it, then retry.",
    NotFoundError: "The browser could not find a camera or microphone. Check that your devices are connected.",
};

const DoctorChatRoom = () => {
    const { id } = useParams();
    const { user } = useContext(Context);
    const navigate = useNavigate();

    const [consultation, setConsultation] = useState(null);
    const [messages, setMessages] = useState([]);
    const [newMessage, setNewMessage] = useState("");
    const [connection, setConnection] = useState("Connecting to the consultation...");
    const [videoStatus, setVideoStatus] = useState("waiting");
    const [playbackBlocked, setPlaybackBlocked] = useState(false);
    const [callStarted, setCallStarted] = useState(false);
    const [startingCamera, setStartingCamera] = useState(false);
    const [captureError, setCaptureError] = useState("");
    const [offerCameraOnly, setOfferCameraOnly] = useState(false);
    const [cameraOn, setCameraOn] = useState(true);
    const [micOn, setMicOn] = useState(true);
    const [hasMic, setHasMic] = useState(false);
    const [sending, setSending] = useState(false);

    const socketRef = useRef(null);
    const streamRef = useRef(null);
    const joinedRef = useRef(false);
    const roomRef = useRef(null);
    const localVideoRef = useRef(null);
    const remoteVideoRef = useRef(null);
    const chatEndRef = useRef(null);

    useEffect(() => {
        const lifetime = new AbortController();
        roomRef.current = lifetime;
        const request = { withCredentials: true, params: { role: ROLE }, signal: lifetime.signal };
        const socket = io(API_URL, { autoConnect: false, withCredentials: true, auth: { role: ROLE } });
        socketRef.current = socket;

        let peer;
        let callId;
        let videoTimeout;

        const clearPeer = () => {
            clearTimeout(videoTimeout);
            const previous = peer;
            peer = undefined;
            previous?.destroy();
            if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
        };

        const resetVideo = () => {
            callId = undefined;
            clearPeer();
            setVideoStatus("waiting");
        };

        const failVideo = () => {
            callId = undefined;
            clearPeer();
            setVideoStatus("failed");
        };

        const prepareCall = (nextCallId) => {
            clearPeer();
            callId = nextCallId;
            setPlaybackBlocked(false);
            setVideoStatus("connecting");
            videoTimeout = setTimeout(failVideo, 25000);
        };

        const createPeer = (initiator, nextCallId) => {
            try {
                const iceServers = import.meta.env.VITE_ICE_SERVERS;
                const current = new Peer({
                    initiator,
                    trickle: false,
                    stream: streamRef.current ?? undefined,
                    ...(iceServers && { config: { iceServers: JSON.parse(iceServers) } }),
                });
                peer = current;

                current.on("signal", (signal) => {
                    if (peer === current && socket.connected) {
                        socket.emit(initiator ? "callUser" : "answerCall", { callId: nextCallId, signal });
                    }
                });
                current.on("connect", () => {
                    if (peer !== current) return;
                    clearTimeout(videoTimeout);
                    setVideoStatus((status) => status === "connecting" ? "outgoing" : status);
                });
                current.on("stream", (remoteStream) => {
                    const video = remoteVideoRef.current;
                    if (peer !== current || !video) return;
                    clearTimeout(videoTimeout);
                    video.srcObject = remoteStream;
                    setVideoStatus("connected");
                    video.play().catch(() => {
                        if (peer === current) setPlaybackBlocked(true);
                    });
                });
                current.on("error", (error) => {
                    console.error("Consultation video error:", error);
                    if (peer === current) failVideo();
                });
                current.on("close", () => {
                    if (peer === current) failVideo();
                });
                return current;
            } catch (error) {
                console.error("Could not start consultation video:", error);
                failVideo();
            }
        };

        socket.on("connect", () => {
            setConnection("Joining the consultation...");
            socket.timeout(10000).emit("joinRoom", { consultationId: id }, (error, result) => {
                if (lifetime.signal.aborted || !socket.connected) return;
                if (error || result?.error) {
                    setConnection(result?.error || "Could not join the consultation. Reopen it to try again.");
                    socket.disconnect();
                    return;
                }

                joinedRef.current = true;
                setConnection("");
                if (streamRef.current) socket.emit("mediaReady");
                axios.get(`${API_URL}/api/v1/consultation/chat/${id}`, request)
                    .then(({ data }) => {
                        if (lifetime.signal.aborted) return;
                        const historyIds = new Set(data.messages.map((message) => message._id));
                        setMessages((current) => [
                            ...data.messages,
                            ...current.filter((message) => !historyIds.has(message._id)),
                        ]);
                    })
                    .catch(() => {
                        if (!lifetime.signal.aborted) toast.error("Could not load chat history.");
                    });
            });
        });

        socket.on("connect_error", (error) => {
            setConnection(socket.active ? "Connection lost. Reconnecting..." : error.message);
        });
        socket.on("disconnect", (reason) => {
            joinedRef.current = false;
            resetVideo();
            if (reason !== "io client disconnect") {
                setConnection(socket.active ? "Connection lost. Reconnecting..." : "Disconnected from the consultation.");
            }
        });
        socket.on("chatMessage", (message) => {
            setMessages((current) => current.some((item) => item._id === message._id)
                ? current
                : [...current, message]);
        });
        socket.on("videoConnecting", ({ callId: nextCallId }) => prepareCall(nextCallId));
        socket.on("startCall", ({ callId: nextCallId }) => {
            prepareCall(nextCallId);
            createPeer(true, nextCallId);
        });
        socket.on("incomingCall", ({ callId: incomingId, signal }) => {
            if (callId === incomingId) createPeer(false, incomingId)?.signal(signal);
        });
        socket.on("callAccepted", ({ callId: acceptedId, signal }) => {
            if (callId === acceptedId) peer?.signal(signal);
        });
        socket.on("userLeft", resetVideo);
        socket.on("consultationClosed", ({ status }) => {
            toast.info(status === "Cancelled" ? "Consultation cancelled." : "Consultation ended.");
            navigate(LIST_PATH, { replace: true });
        });

        axios.get(`${API_URL}/api/v1/consultation/${id}`, request)
            .then(({ data }) => {
                if (lifetime.signal.aborted) return;
                if (["Completed", "Cancelled"].includes(data.consultation.status)) {
                    toast.info("This consultation is closed.");
                    navigate(LIST_PATH, { replace: true });
                    return;
                }
                setConsultation(data.consultation);
                socket.connect();
            })
            .catch((error) => {
                if (lifetime.signal.aborted) return;
                toast.error(error.response?.data?.message || "Could not load the consultation.");
                navigate(LIST_PATH, { replace: true });
            });

        return () => {
            lifetime.abort();
            joinedRef.current = false;
            socket.removeAllListeners();
            socket.disconnect();
            clearPeer();
            streamRef.current?.getTracks().forEach((track) => track.stop());
            streamRef.current = null;
        };
    }, [id, navigate]);

    const startCamera = async (withMic) => {
        const lifetime = roomRef.current;
        if (!navigator.mediaDevices?.getUserMedia) {
            setCaptureError("Camera access requires HTTPS or localhost in a supported browser.");
            setOfferCameraOnly(false);
            return;
        }

        setStartingCamera(true);
        setCaptureError("");
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: withMic });
            if (lifetime.signal.aborted) {
                stream.getTracks().forEach((track) => track.stop());
                return;
            }

            streamRef.current = stream;
            localVideoRef.current.srcObject = stream;
            const audioAvailable = stream.getAudioTracks().length > 0;
            setHasMic(audioAvailable);
            setMicOn(audioAvailable);
            setCallStarted(true);
            if (joinedRef.current && socketRef.current?.connected) socketRef.current.emit("mediaReady");
        } catch (error) {
            if (lifetime.signal.aborted) return;
            console.warn("Consultation camera request failed:", error.name);
            const message = captureErrors[error.name] || "Could not start the camera. Check browser permissions, then retry.";
            setCaptureError(withMic ? message : message.replace("camera or microphone", "camera"));
            if (withMic) setOfferCameraOnly(true);
        } finally {
            if (!lifetime.signal.aborted) setStartingCamera(false);
        }
    };

    const retryVideo = () => {
        if (!joinedRef.current || !socketRef.current?.connected) return;
        setVideoStatus("waiting");
        socketRef.current.emit("retryVideo");
    };

    const playRemoteVideo = async () => {
        try {
            await remoteVideoRef.current.play();
            setPlaybackBlocked(false);
        } catch {
            toast.error("Could not play the incoming video.");
        }
    };

    const sendMessage = (event) => {
        event.preventDefault();
        const draft = newMessage;
        const socket = socketRef.current;
        const lifetime = roomRef.current;
        if (!draft.trim() || connection || !socket?.connected || sending) return;

        setSending(true);
        socket.timeout(10000).emit("chatMessage", { message: draft }, (error, result) => {
            if (lifetime.signal.aborted) return;
            setSending(false);
            if (error || result?.error) {
                toast.error(result?.error || "Could not confirm delivery.");
                return;
            }
            setNewMessage((current) => current === draft ? "" : current);
        });
    };

    const toggleCamera = () => {
        streamRef.current.getVideoTracks().forEach((track) => { track.enabled = !cameraOn; });
        setCameraOn(!cameraOn);
    };

    const toggleMic = () => {
        streamRef.current.getAudioTracks().forEach((track) => { track.enabled = !micOn; });
        setMicOn(!micOn);
    };

    const endConsultation = async () => {
        try {
            await axios.put(`${API_URL}/api/v1/consultation/end/${id}`, {}, { withCredentials: true });
            if (!roomRef.current.signal.aborted) navigate(LIST_PATH, { replace: true });
        } catch (error) {
            toast.error(error.response?.data?.message || "Could not end the consultation.");
        }
    };


    useEffect(() => {
        chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }, [messages]);


    if (!consultation) {
        return (
            <div className="consultation-loading">
                <div className="spinner"></div>
                <p>Loading consultation...</p>
            </div>
        );
    }

    return (
        <div className="consultation-room">
            <div className="consultation-header">
                <div className="consultation-header-info">
                    <h2>{consultation.patient.firstName} {consultation.patient.lastName}</h2>
                    <span className="department-tag">{consultation.department}</span>
                </div>
                <div className="consultation-header-actions">
                    <button type="button" className="leave-btn" onClick={() => navigate(LIST_PATH)}>
                        Leave
                    </button>
                    <button type="button" className="end-call-btn" onClick={endConsultation}>
                        End Consultation
                    </button>
                </div>
            </div>

            <div className="consultation-body">
                <div className="video-section">
                    <div className="video-container">
                        <div className="video-wrapper remote-video-wrapper">
                            <video ref={remoteVideoRef} autoPlay playsInline className="remote-video" />
                            {!connection && videoStatus === "connected" && playbackBlocked && (
                                <div className="video-placeholder">
                                    <button type="button" className="start-camera-btn" onClick={playRemoteVideo}>Play video</button>
                                </div>
                            )}
                            {(connection || videoStatus !== "connected") && (
                                <div className="video-placeholder">
                                    <p role="status">{connection || {
                                        waiting: "Waiting for the patient to share video...",
                                        outgoing: "Your video is live. Waiting for the patient to share theirs...",
                                        connecting: "Connecting video...",
                                        failed: "Could not connect video.",
                                    }[videoStatus]}</p>
                                    {!connection && videoStatus === "failed" && (
                                        <button className="start-camera-btn" onClick={retryVideo}>Retry video</button>
                                    )}
                                </div>
                            )}
                        </div>
                        <div className="video-wrapper local-video-wrapper">
                            <video ref={localVideoRef} autoPlay playsInline muted className="local-video" />
                            {!callStarted && (
                                <div className="video-placeholder local-placeholder">
                                    <div className="camera-setup">
                                        {captureError && <p role="alert">{captureError}</p>}
                                        <button type="button" className="start-camera-btn" onClick={() => startCamera(true)} disabled={startingCamera}>
                                            {startingCamera ? "Starting camera..." : "Start Camera"}
                                        </button>
                                        {offerCameraOnly && (
                                            <button type="button" className="start-camera-btn" onClick={() => startCamera(false)} disabled={startingCamera}>
                                                Use Camera Only
                                            </button>
                                        )}
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>

                    {callStarted && (
                        <div className="video-controls">
                            <button
                                className={`control-btn ${!cameraOn ? "off" : ""}`}
                                onClick={toggleCamera}
                            >
                                {cameraOn ? "📷" : "🚫"}
                            </button>
                            <button
                                className={`control-btn ${!micOn ? "off" : ""}`}
                                onClick={toggleMic}
                                disabled={!hasMic}
                                aria-label={hasMic ? (micOn ? "Mute microphone" : "Unmute microphone") : "Microphone unavailable"}
                                title={hasMic ? (micOn ? "Mute" : "Unmute") : "Microphone unavailable"}
                            >
                                {micOn ? "🎤" : "🔇"}
                            </button>
                        </div>
                    )}
                </div>

                <div className="chat-section">
                    <div className="chat-header">
                        <h3>💬 Chat</h3>
                    </div>
                    <div className="chat-messages">
                        {messages.map((msg) => (
                            <div
                                key={msg._id}
                                className={`chat-msg ${msg.senderId === user._id ? "sent" : "received"}`}
                            >
                                <span className="chat-sender">{msg.senderName}</span>
                                <p className="chat-text">{msg.message}</p>
                                <span className="chat-time">
                                    {new Date(msg.timestamp).toLocaleTimeString([], {
                                        hour: "2-digit",
                                        minute: "2-digit",
                                    })}
                                </span>
                            </div>
                        ))}
                        <div ref={chatEndRef} />
                    </div>
                    <form className="chat-input-form" onSubmit={sendMessage}>
                        <input
                            type="text"
                            placeholder="Type a message..."
                            value={newMessage}
                            onChange={(e) => setNewMessage(e.target.value)}
                        />
                        <button type="submit" disabled={Boolean(connection) || sending}>Send</button>
                    </form>
                </div>
            </div>
        </div>
    );
};

export default function DoctorChatRoomRoute() {
    const { id } = useParams();
    return <DoctorChatRoom key={id} />;
}
