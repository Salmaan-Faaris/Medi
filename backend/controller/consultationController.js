import { catchAsyncErrors } from "../middlewares/catchAsyncErrors.js";
import ErrorHandler from "../middlewares/errorMiddleware.js";
import { Consultation } from "../models/consultationSchema.js";
import { ChatMessage } from "../models/chatMessageSchema.js";
import { User } from "../models/userSchema.js";
import crypto from "crypto";
import { activateConsultation, getParticipantConsultation, openStatuses } from "../utils/consultationAccess.js";

// Doctor creates a consultation for a patient
export const createConsultation = catchAsyncErrors(async (req, res, next) => {
    const { patientEmail, scheduledDate, scheduledTime, notes } = req.body;

    if (!patientEmail || !scheduledDate || !scheduledTime) {
        return next(
            new ErrorHandler("Please provide patient email, date, and time!", 400)
        );
    }

    const patient = await User.findOne({ email: patientEmail, role: "Patient" });
    if (!patient) {
        return next(new ErrorHandler("Patient not found with this email!", 404));
    }

    const doctor = req.user;
    const roomId = crypto.randomBytes(16).toString("hex");

    const consultation = await Consultation.create({
        doctorId: doctor._id,
        patientId: patient._id,
        doctor: {
            firstName: doctor.firstName,
            lastName: doctor.lastName,
        },
        patient: {
            firstName: patient.firstName,
            lastName: patient.lastName,
        },
        department: doctor.doctorDepartment,
        scheduledDate,
        scheduledTime,
        roomId,
        notes: notes || "",
    });

    res.status(200).json({
        success: true,
        message: "Consultation scheduled successfully!",
        consultation,
    });
});

// Patient gets their consultations (inbox)
export const getPatientConsultations = catchAsyncErrors(
    async (req, res, next) => {
        const consultations = await Consultation.find({
            patientId: req.user._id,
        }).sort({ createdAt: -1 });

        res.status(200).json({
            success: true,
            consultations,
        });
    }
);

// Doctor gets their consultations
export const getDoctorConsultations = catchAsyncErrors(
    async (req, res, next) => {
        const consultations = await Consultation.find({
            doctorId: req.user._id,
        }).sort({ createdAt: -1 });

        res.status(200).json({
            success: true,
            consultations,
        });
    }
);

// Join a consultation (mark as Active)
export const joinConsultation = catchAsyncErrors(async (req, res) => {
    const consultation = await activateConsultation(req.params.id, req.user._id);
    res.status(200).json({ success: true, consultation });
});

const closeConsultation = (status, message) => catchAsyncErrors(async (req, res, next) => {
    const { id } = req.params;
    const consultation = await getParticipantConsultation(id, req.user._id);
    if (!consultation.doctorId.equals(req.user._id)) {
        return next(new ErrorHandler("Only the assigned doctor can close this consultation.", 403));
    }

    const closed = await Consultation.findOneAndUpdate(
        { _id: id, status: { $in: openStatuses } },
        { status }
    );
    if (!closed && consultation.status !== status) {
        const latest = await Consultation.findById(id);
        if (latest?.status !== status) {
            return next(new ErrorHandler("This consultation is already closed.", 400));
        }
    }

    const room = req.app.get("consultationSockets")?.in(consultation.roomId);
    room?.emit("consultationClosed", { status });
    room?.disconnectSockets();

    res.status(200).json({ success: true, message });
});

export const endConsultation = closeConsultation("Completed", "Consultation ended successfully!");
export const cancelConsultation = closeConsultation("Cancelled", "Consultation cancelled!");

// Get chat history for a consultation
export const getChatHistory = catchAsyncErrors(async (req, res) => {
    const { id } = req.params;
    await getParticipantConsultation(id, req.user._id);

    const messages = await ChatMessage.find({
        consultationId: id,
    }).sort({ timestamp: 1 });

    res.status(200).json({ success: true, messages });
});

export const getConsultation = catchAsyncErrors(async (req, res) => {
    const consultation = await getParticipantConsultation(req.params.id, req.user._id);
    res.status(200).json({ success: true, consultation });
});
