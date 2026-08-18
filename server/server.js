import express from 'express';
import mongoose from 'mongoose';
import cors from 'cors';
import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';

// Import models
import User from './models/User.js';
import Attendance from './models/attendance.js';
import LeaveRequest from './models/LeaveRequest.js';

dotenv.config();

const app = express();

// Middleware
app.use(cors());
app.use(express.json());

// Database Connection
if (!process.env.MONGO_URI) {
  console.error('❌ Error: MONGO_URI is not defined in .env file.');
  process.exit(1);
}

mongoose.connect(process.env.MONGO_URI)
  .then(() => console.log('✅ Connected to MongoDB'))
  .catch((err) => console.error('❌ MongoDB Connection Error:', err));

// --- ROUTES ---

// 1. Login Route
app.post('/api/login', async (req, res) => {
  const { role, userId, password } = req.body;

  try {
    const user = await User.findOne({ userId, role });
    
    if (!user) {
      return res.status(404).json({ success: false, message: "User not found for this role." });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    
    if (isMatch) {
      res.json({ 
        success: true, 
        message: `Welcome ${user.role}!`, 
        role: user.role,
        user: { 
          id: user._id,
          userId: user.userId, 
          name: user.name || user.userId, 
          role: user.role,
          department: user.department || 'CSE',
          section: user.section || 'A'
        } 
      });
    } else {
      res.status(401).json({ success: false, message: "Incorrect password." });
    }
  } catch (error) {
    res.status(500).json({ success: false, message: "Server error." });
  }
});

// 2. Enroll/Register New User
app.post('/api/enroll', async (req, res) => {
  const { name, userId, password, role, department, section } = req.body;

  try {
    // Check if user ID already exists
    const existingUser = await User.findOne({ userId });
    if (existingUser) {
      return res.status(400).json({ success: false, message: `User ID '${userId}' is already registered.` });
    }

    // Hash password
    const hashedPassword = await bcrypt.hash(password, 10);

    // Create new record
    const newUser = new User({ 
      name,
      userId, 
      password: hashedPassword, 
      role: role || 'Student',
      department: department || 'CSE',
      section: section || 'A'
    });

    await newUser.save();
    res.status(201).json({ success: true, message: `Successfully enrolled ${name} (${userId})!` });
  } catch (err) {
    console.error("Enrollment Error:", err);
    res.status(500).json({ success: false, message: "Database enrollment failed: " + err.message });
  }
});

// 3. Get single student profile
app.get('/api/student/profile/:userId', async (req, res) => {
  try {
    const { userId } = req.params;
    const user = await User.findOne({ userId, role: 'Student' }).select('-password');
    
    if (!user) {
      return res.status(404).json({ success: false, message: 'Student profile not found in database.' });
    }

    res.json({
      success: true,
      user: {
        id: user._id,
        userId: user.userId,
        name: user.name || user.userId,
        department: user.department || 'CSE',
        section: user.section || 'A',
        labBatch: user.labBatch || 'Unassigned'
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Server error retrieving profile.' });
  }
});

// 4. Delete Student Route
app.delete('/api/students/:id', async (req, res) => {
  try {
    const { id } = req.params;

    let query = {};
    if (mongoose.Types.ObjectId.isValid(id)) {
      query = { $or: [{ _id: id }, { userId: id }, { studentId: id }] };
    } else {
      query = { $or: [{ userId: id }, { studentId: id }] };
    }

    const deletedStudent = await User.findOneAndDelete(query);

    if (!deletedStudent) {
      return res.status(404).json({
        success: false,
        message: `Student with ID '${id}' not found in database.`
      });
    }

    return res.status(200).json({
      success: true,
      message: `Student ${id} removed successfully.`
    });
  } catch (error) {
    console.error("Backend Delete Error:", error);
    return res.status(500).json({
      success: false,
      message: "Database operation failed: " + error.message
    });
  }
});

// 5. Get All Students
app.get('/api/students', async (req, res) => {
  try {
    const students = await User.find({ role: 'Student' }).select('-password');
    res.json(students);
  } catch (error) {
    res.status(500).json({ message: "Error fetching students" });
  }
});

// 6. Get CSE-A Department Students
app.get('/api/students/cse-a', async (req, res) => {
  try {
    const { sortBy = 'userId' } = req.query;
    const sortOptions = {};
    
    sortOptions[sortBy] = sortBy === 'gpa' ? -1 : 1;

    const students = await User.find({ role: 'Student', department: 'CSE', section: 'A' })
      .select('-password')
      .sort(sortOptions);

    res.json({ success: true, data: students });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// 7. Assign Lab Batches
app.post('/api/students/cse-a/assign-batches', async (req, res) => {
  try {
    const { batchSize = 20 } = req.body;
    const students = await User.find({ role: 'Student', department: 'CSE', section: 'A' }).sort({ userId: 1 });

    const updates = students.map((student, index) => {
      const batchNum = Math.floor(index / batchSize) + 1;
      return User.findByIdAndUpdate(
        student._id, 
        { labBatch: `A${batchNum}` }, 
        { strict: false }
      );
    });

    await Promise.all(updates);
    res.json({ success: true, message: `Successfully assigned ${students.length} students into batches of ${batchSize}.` });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// 8. Check Attendance Exists
app.get('/api/attendance/check', async (req, res) => {
  try {
    const { date } = req.query;
    const record = await Attendance.findOne({ date });
    res.json({ exists: !!record });
  } catch (error) {
    res.status(500).json({ exists: false, message: "Error checking attendance date." });
  }
});

// 9. Submit Attendance
app.post('/api/attendance/submit', async (req, res) => {
  const { date, records } = req.body;
  try {
    const existing = await Attendance.findOne({ date });
    if (existing) {
      return res.status(400).json({ success: false, message: "Attendance for this date has already been recorded!" });
    }

    const newRecord = new Attendance({ date, records });
    await newRecord.save();
    res.json({ success: true, message: "Attendance saved successfully" });
  } catch (err) {
    res.status(500).json({ success: false, message: "Database error" });
  }
});

// 10. Get Attendance Summary Stats
app.get('/api/attendance/summary', async (req, res) => {
  try {
    const { date } = req.query;
    const queryDate = date || new Date().toISOString().split('T')[0];

    const attendanceRecord = await Attendance.findOne({ date: queryDate });

    if (!attendanceRecord || !attendanceRecord.records) {
      return res.json({
        success: true,
        date: queryDate,
        present: 0,
        absent: 0,
        halfDay: 0,
        leave: 0,
        markedCount: 0
      });
    }

    const records = attendanceRecord.records;
    const present = records.filter(r => r.status === 'Present').length;
    const absent = records.filter(r => r.status === 'Absent').length;
    const halfDay = records.filter(r => r.status === 'Half Day').length;
    const leave = records.filter(r => r.status === 'Leave').length;

    res.json({
      success: true,
      date: queryDate,
      present,
      absent,
      halfDay,
      leave,
      markedCount: records.length
    });
  } catch (error) {
    console.error("Error fetching attendance summary:", error);
    res.status(500).json({ success: false, message: "Error calculating attendance summary." });
  }
});

// 11. Submit Leave Request (Student)
app.post('/api/leave-request', async (req, res) => {
  try {
    const { userId, name, reason, startDate, endDate } = req.body;
    
    const newLeave = new LeaveRequest({
      userId,
      name,
      reason,
      startDate,
      endDate,
      status: 'Pending'
    });
    await newLeave.save();

    res.json({ success: true, message: 'Leave request submitted successfully!' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Error submitting leave request.' });
  }
});

// 12. Get All Leave Requests (For Admin & Teacher Portals)
app.get('/api/leave-requests', async (req, res) => {
  try {
    const leaves = await LeaveRequest.find().sort({ createdAt: -1 });
    res.json({ success: true, leaves });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Error fetching leave requests.' });
  }
});

// 13. Get Student's Specific Leaves (For Student Portal Sync)
app.get('/api/leave-requests/:userId', async (req, res) => {
  try {
    const { userId } = req.params;
    const requests = await LeaveRequest.find({ userId }).sort({ createdAt: -1 });
    res.json({ success: true, requests });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Error fetching requests.' });
  }
});

// 14. Approve / Reject Leave Request
app.put('/api/leave-request/approve/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    const updated = await LeaveRequest.findByIdAndUpdate(id, { status }, { new: true });
    
    res.json({ success: true, message: `Leave request ${status.toLowerCase()} successfully!`, leave: updated });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Error updating leave status.' });
  }
});
// --- SCHEMAS FOR NOTICES & TIMETABLE ---
const noticeSchema = new mongoose.Schema({
  title: { type: String, required: true },
  desc: { type: String, required: true },
  tag: { type: String, default: 'General' },
  date: { type: String, default: () => new Date().toISOString().split('T')[0] }
}, { timestamps: true });

const Notice = mongoose.models.Notice || mongoose.model('Notice', noticeSchema);

const timetableSchema = new mongoose.Schema({
  department: { type: String, default: 'CSE' },
  section: { type: String, default: 'A' },
  timetable: { type: Array, required: true }
}, { timestamps: true });

const TimetableModel = mongoose.models.Timetable || mongoose.model('Timetable', timetableSchema);

// --- ROUTES ---

// 1. Get All Notices (For Student & Teacher Dashboards)
app.get('/api/notices', async (req, res) => {
  try {
    const notices = await Notice.find().sort({ createdAt: -1 });
    res.json({ success: true, notices });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Error fetching notices.' });
  }
});

// 2. Publish New Notice (From Admin Dashboard)
app.post('/api/notices', async (req, res) => {
  try {
    const { title, desc, tag, date } = req.body;
    const newNotice = new Notice({ title, desc, tag, date });
    await newNotice.save();
    res.json({ success: true, message: 'Notice published and saved to DB!', notice: newNotice });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Error saving notice.' });
  }
});

// 3. Delete Notice (From Admin Dashboard)
app.delete('/api/notices/:id', async (req, res) => {
  try {
    const { id } = req.params;
    await Notice.findByIdAndDelete(id);
    res.json({ success: true, message: 'Notice deleted successfully.' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Error deleting notice.' });
  }
});

// 4. Get Current Timetable (For Student & Teacher Dashboards)
app.get('/api/timetable', async (req, res) => {
  try {
    const record = await TimetableModel.findOne({ department: 'CSE', section: 'A' }).sort({ updatedAt: -1 });
    res.json({ success: true, timetable: record ? record.timetable : [] });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Error fetching timetable.' });
  }
});

// 5. Save/Update Timetable (From Admin Dashboard)
app.post('/api/timetable', async (req, res) => {
  try {
    const { timetable } = req.body;
    const updated = await TimetableModel.findOneAndUpdate(
      { department: 'CSE', section: 'A' },
      { timetable },
      { upsert: true, new: true }
    );
    res.json({ success: true, message: 'Timetable saved and broadcast to all dashboards!', timetable: updated.timetable });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Error saving timetable.' });
  }
});
// --- ACADEMIC RECORD SCHEMA & MODEL (Inside server.js or models/Academic.js) ---
const academicSchema = new mongoose.Schema({
  userId: { type: String, required: true, unique: true },
  cgpa: { type: String, default: "0.00" },
  semesters: [
    {
      sem: { type: String },
      completed: { type: Boolean, default: false },
      subjects: [
        {
          code: { type: String },
          name: { type: String },
          credits: { type: Number, default: 0 },
          grade: { type: String, default: "S" },
          points: { type: Number, default: 10 }
        }
      ]
    }
  ]
}, { timestamps: true });

const AcademicRecord = mongoose.models.AcademicRecord || mongoose.model('AcademicRecord', academicSchema);

// --- ROUTES TO ADD IN server.js ---

// 1. Get Academic Details for a Student
app.get('/api/student/academic/:userId', async (req, res) => {
  try {
    const { userId } = req.params;
    const record = await AcademicRecord.findOne({ userId });
    if (record) {
      return res.json({ success: true, semesters: record.semesters, cgpa: record.cgpa });
    }
    return res.json({ success: true, semesters: [], cgpa: "0.00" });
  } catch (error) {
    console.error("Error fetching academic data:", error);
    res.status(500).json({ success: false, message: "Error fetching academic record." });
  }
});

// 2. Save / Update Academic Details and Sync with User Document
app.put('/api/student/academic/:userId', async (req, res) => {
  try {
    const { userId } = req.params;
    const { semesters, cgpa } = req.body;

    // Save/Update academic record
    const updatedRecord = await AcademicRecord.findOneAndUpdate(
      { userId },
      { userId, semesters, cgpa },
      { upsert: true, new: true }
    );

    // Also update the User document's cgpa field so student list displays it immediately
    await User.findOneAndUpdate({ userId }, { cgpa });

    return res.json({
      success: true,
      message: "Academic marks and CGPA saved successfully to database!",
      data: updatedRecord
    });
  } catch (error) {
    console.error("Error updating academic record:", error);
    res.status(500).json({ success: false, message: "Error saving academic record: " + error.message });
  }
});

// Get all registered Faculty Members (from Users collection + custom entries)
app.get('/api/faculty-members', async (req, res) => {
  try {
    const teachers = await User.find({ role: { $in: ['Teacher', 'Faculty'] } }).select('-password');
    res.json({ success: true, faculty: teachers });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Error fetching faculty members.' });
  }
});

// --- CLASS TEACHER ALLOCATION SCHEMA ---
const classTeacherSchema = new mongoose.Schema({
  department: { type: String, required: true },
  section: { type: String, required: true },
  facultyName: { type: String, required: true },
  facultyId: { type: String, required: true }
}, { timestamps: true });

const ClassTeacher = mongoose.models.ClassTeacher || mongoose.model('ClassTeacher', classTeacherSchema);

// --- ROUTES ---

// 1. Assign / Save Class Teacher Allocation (From Admin Dashboard)
app.post('/api/class-teacher/assign', async (req, res) => {
  try {
    const { department, section, facultyName, facultyId } = req.body;
    
    if (!department || !section || !facultyName) {
      return res.status(400).json({ success: false, message: "Department, Section, and Faculty are required." });
    }

    const allocation = await ClassTeacher.findOneAndUpdate(
      { department, section },
      { department, section, facultyName, facultyId },
      { upsert: true, new: true }
    );

    res.json({
      success: true,
      message: `Assigned ${facultyName} as Class Teacher for ${department}-${section}!`,
      allocation
    });
  } catch (error) {
    console.error("Error assigning class teacher:", error);
    res.status(500).json({ success: false, message: "Server error assigning class teacher." });
  }
});

// 2. Get All Class Teacher Allocations (For Admin Dashboard)
app.get('/api/class-teachers', async (req, res) => {
  try {
    const allocations = await ClassTeacher.find();
    res.json({ success: true, allocations });
  } catch (error) {
    res.status(500).json({ success: false, message: "Error fetching class teachers." });
  }
});

// 3. Get Specific Class Teacher for a Department & Section (For Student Dashboard)
app.get('/api/class-teacher/:department/:section', async (req, res) => {
  try {
    const { department, section } = req.params;
    const allocation = await ClassTeacher.findOne({ department, section });
    res.json({
      success: true,
      classTeacher: allocation ? allocation.facultyName : "Not Assigned"
    });
  } catch (error) {
    res.status(500).json({ success: false, message: "Error fetching class teacher." });
  }
});

// --- ASSIGNMENT SCHEMA & MODEL ---
const assignmentSchema = new mongoose.Schema({
  title: { type: String, required: true },
  subject: { type: String, required: true },
  dueDate: { type: String, required: true },
  facultyName: { type: String, default: "Faculty Member" },
  facultyId: { type: String, default: "FAC-101" },
  department: { type: String, default: "CSE" },
  section: { type: String, default: "A" },
  status: { type: String, default: "Active" }
}, { timestamps: true });

const Assignment = mongoose.models.Assignment || mongoose.model('Assignment', assignmentSchema);

// --- ROUTES ---

// 1. Create Assignment (1-Click Publish from Teacher Dashboard)
app.post('/api/assignments', async (req, res) => {
  try {
    const { title, subject, dueDate, facultyName, facultyId, department, section } = req.body;
    if (!title || !subject || !dueDate) {
      return res.status(400).json({ success: false, message: "Title, Subject, and Due Date are required." });
    }

    const newAssignment = new Assignment({
      title,
      subject,
      dueDate,
      facultyName: facultyName || "Faculty Member",
      facultyId: facultyId || "FAC-101",
      department: department || "CSE",
      section: section || "A",
      status: "Active"
    });

    await newAssignment.save();
    res.json({ success: true, message: "Assignment published and broadcast to students!", assignment: newAssignment });
  } catch (error) {
    console.error("Error creating assignment:", error);
    res.status(500).json({ success: false, message: "Error saving assignment." });
  }
});

// 2. Get All Assignments (For Teacher and Student Portals)
app.get('/api/assignments', async (req, res) => {
  try {
    const assignments = await Assignment.find().sort({ createdAt: -1 });
    res.json({ success: true, assignments });
  } catch (error) {
    res.status(500).json({ success: false, message: "Error fetching assignments." });
  }
});

// 3. Delete Assignment (From Teacher Dashboard)
app.delete('/api/assignments/:id', async (req, res) => {
  try {
    const { id } = req.params;
    await Assignment.findByIdAndDelete(id);
    res.json({ success: true, message: "Assignment removed successfully." });
  } catch (error) {
    res.status(500).json({ success: false, message: "Error deleting assignment." });
  }
});

// 4. Change Password Route (For Teacher & Student Portals)
app.put('/api/change-password', async (req, res) => {
  try {
    const { userId, currentPassword, newPassword } = req.body;
    if (!userId || !newPassword) {
      return res.status(400).json({ success: false, message: "User ID and new password are required." });
    }

    const user = await User.findOne({ userId });
    if (!user) {
      return res.status(404).json({ success: false, message: "User not found." });
    }

    if (currentPassword) {
      const isMatch = await bcrypt.compare(currentPassword, user.password);
      if (!isMatch) {
        return res.status(400).json({ success: false, message: "Current password does not match our records." });
      }
    }

    const salt = await bcrypt.genSalt(10);
    user.password = await bcrypt.hash(newPassword, salt);
    await user.save();

    res.json({ success: true, message: "Password updated successfully in database!" });
  } catch (error) {
    console.error("Error updating password:", error);
    res.status(500).json({ success: false, message: "Error updating password." });
  }
});

// --- ADMIN PROFILE & CREDENTIALS UPDATE ROUTE ---
app.put('/api/admin/profile', async (req, res) => {
  try {
    const { currentUsername, newUsername, currentPassword, newPassword } = req.body;
    
    // Find admin record in User collection
    const adminUser = await User.findOne({ role: 'Admin' });
    if (!adminUser) {
      return res.status(404).json({ success: false, message: "Admin account record not found." });
    }

    // Verify current password if provided
    if (currentPassword) {
      const isMatch = await bcrypt.compare(currentPassword, adminUser.password);
      if (!isMatch) {
        return res.status(400).json({ success: false, message: "Current password is incorrect." });
      }
    }

    // Update username / name if changed
    if (newUsername && newUsername.trim()) {
      adminUser.name = newUsername.trim();
    }

    // Update password if new one is provided
    if (newPassword && newPassword.trim()) {
      const salt = await bcrypt.genSalt(10);
      adminUser.password = await bcrypt.hash(newPassword.trim(), salt);
    }

    await adminUser.save();

    res.json({
      success: true,
      message: "Admin credentials updated successfully in database!",
      user: {
        id: adminUser._id,
        name: adminUser.name,
        userId: adminUser.userId,
        role: adminUser.role
      }
    });
  } catch (error) {
    console.error("Admin profile update error:", error);
    res.status(500).json({ success: false, message: "Server error updating admin profile." });
  }
});


app.post('/api/enroll', async (req, res) => {
  // Destructure mobileNumber along with other fields
  const { name, userId, password, role, department, section, designation, mobileNumber } = req.body;

  try {
    const existingUser = await User.findOne({ userId });
    if (existingUser) {
      return res.status(400).json({ success: false, message: `User ID '${userId}' is already registered.` });
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    const newUser = new User({ 
      name,
      userId, 
      password: hashedPassword, 
      role: role || 'Student',
      department: department || 'CSE',
      section: section || 'A',
      designation: designation || (role === 'Teacher' ? 'Assistant Professor' : undefined),
      mobileNumber: mobileNumber || "" // <-- Save mobile number to database
    });

    await newUser.save();
    res.status(201).json({ success: true, message: `Successfully enrolled ${name} (${userId})!` });
  } catch (err) {
    console.error("Enrollment Error:", err);
    res.status(500).json({ success: false, message: "Database enrollment failed: " + err.message });
  }
});

// Start Server
const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(`🚀 Server running on http://localhost:${PORT}`));