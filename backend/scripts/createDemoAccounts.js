import { randomBytes } from "node:crypto";
import mongoose from "mongoose";
import { connectDatabase } from "../database/dbConnection.js";
import { User } from "../models/userSchema.js";

const demoUsers = [
  { role: "Admin", email: "demo.admin@example.test" },
  { role: "Doctor", email: "demo.doctor@example.test", doctorDepartment: "Cardiology" },
];

async function createDemoAccounts() {
  if (!process.env.MONGO_URI) {
    throw new Error("Set MONGO_URI in backend/config/config.env before running this command.");
  }

  await connectDatabase({ serverSelectionTimeoutMS: 10000 });

  for (const account of demoUsers) {
    if (await User.exists({ email: account.email })) {
      console.log(`${account.role} account already exists (${account.email}).`);
      continue;
    }

    const password = randomBytes(12).toString("hex");
    await User.create({
      firstName: "Demo",
      lastName: account.role,
      phone: "0000000000",
      nic: "00000",
      dob: "1990-01-01",
      gender: "Male",
      ...account,
      password,
    });

    console.log(`\n${account.role} email: ${account.email}\nPassword: ${password}`);
  }
}

try {
  await createDemoAccounts();
} catch (error) {
  if (error.syscall === "querySrv") {
    console.error("Atlas DNS lookup failed. In Atlas, copy the standard mongodb:// connection string and retry.");
  } else if (error instanceof mongoose.Error.MongooseServerSelectionError) {
    console.error("Could not reach MongoDB. Check MONGO_URI and your Atlas IP access list.");
  } else {
    console.error(error.message);
  }
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
