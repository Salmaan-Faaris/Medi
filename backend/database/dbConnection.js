import dns from "node:dns";
import mongoose from "mongoose";

export const connectDatabase = (options = {}) => {
  const uri = process.env.MONGO_URI;

  // The system DNS can refuse the SRV lookup required by Atlas connection strings.
  if (uri?.startsWith("mongodb+srv://")) {
    dns.setServers(["8.8.8.8", "8.8.4.4"]);
  }

  return mongoose.connect(uri, {
    dbName: "Appointment_Management_System",
    family: 4,
    ...options,
  });
};

export const dbConnection = () => {
  connectDatabase()
    .then(() => {
      console.log("Connected to database!");
    })
    .catch((err) => {
      console.log(`Some error while connecting to database: ${err}`);
    });
};
