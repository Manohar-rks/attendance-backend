// models/User.js
import mongoose from 'mongoose';

const userSchema = new mongoose.Schema({
  name: { type: String, required: true },
  userId: { type: String, required: true, unique: true },
  password: { type: String, required: true },
  role: { type: String, enum: ['Student', 'Teacher', 'Admin'], default: 'Student' },
  department: { type: String, default: 'CSE' },
  section: { type: String, default: 'A' },
  designation: { type: String },
  mobileNumber: { type: String, default: "" } // <-- Add this field here
}, { timestamps: true });

export default mongoose.models.User || mongoose.model('User', userSchema);