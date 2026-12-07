import ErrorHandler from "../middlewares/errorMiddleware.js";
import { Consultation } from "../models/consultationSchema.js";

export const openStatuses = ["Scheduled", "Active"];

export async function getParticipantConsultation(id, userId) {
  const consultation = await Consultation.findById(id);
  if (!consultation) {
    throw new ErrorHandler("Consultation not found!", 404);
  }
  if (!consultation.doctorId.equals(userId) && !consultation.patientId.equals(userId)) {
    throw new ErrorHandler("You are not authorized for this consultation!", 403);
  }
  return consultation;
}

export async function activateConsultation(id, userId) {
  const consultation = await getParticipantConsultation(id, userId);
  if (consultation.status === "Active") return consultation;

  if (consultation.status === "Scheduled") {
    const active = await Consultation.findOneAndUpdate(
      { _id: id, status: { $in: openStatuses } },
      { status: "Active" },
      { new: true }
    );
    if (active) return active;
  }

  throw new ErrorHandler("This consultation is closed.", 400);
}
