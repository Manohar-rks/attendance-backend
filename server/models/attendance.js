// models/Attendance.js
import mongoose from 'mongoose';
import express from 'express';

const router = express.Router();

const attendanceSchema = new mongoose.Schema({
    date: {
        type: String,
        required: true
    },

    records: [{
        userId: String,
        status: {
            type: String,
            enum: ['Present', 'Absent', 'Half Day', 'Leave']
        }
    }]
});

// Create model BEFORE using Attendance
const Attendance = mongoose.model('Attendance', attendanceSchema);


// ============================================================
// POST: /api/attendance/submit
// ============================================================
router.post('/submit', async (req, res) => {
    const { date, studentRecords } = req.body;

    try {

        // Check if attendance already exists for this specific date
        const existingAttendance = await Attendance.findOne({ date: date });

        if (existingAttendance) {
            return res.status(400).json({
                success: false,
                message: "Attendance for this date has already been recorded!"
            });
        }

        // Save the new records
        const newRecord = new Attendance({
            date,
            records: studentRecords
        });

        await newRecord.save();

        res.status(201).json({
            success: true,
            message: "Attendance saved successfully."
        });

    } catch (error) {
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});


// ============================================================
// GET: /api/attendance/summary
// Student attendance summary
// ============================================================
router.get('/summary', async (req, res) => {

    try {

        const { userId } = req.query;

        if (!userId) {
            return res.status(400).json({
                success: false,
                message: "Student userId is required."
            });
        }


        // ----------------------------------------------------
        // IMPORTANT:
        // Get ALL attendance dates from MongoDB
        // ----------------------------------------------------
        const allAttendance = await Attendance.find({})
            .sort({ date: 1 });


        // ----------------------------------------------------
        // Only count dates where THIS STUDENT has a record
        // ----------------------------------------------------
        const studentAttendance = allAttendance
            .map(attendance => {

                const studentRecord = attendance.records.find(
                    record => String(record.userId) === String(userId)
                );

                if (!studentRecord) {
                    return null;
                }

                return {
                    date: attendance.date,
                    status: studentRecord.status
                };

            })
            .filter(Boolean);


        // ----------------------------------------------------
        // Total working days = UNIQUE ATTENDANCE DATES
        //
        // NOT number of students.
        // ----------------------------------------------------
        const uniqueDates = [
            ...new Set(studentAttendance.map(record => record.date))
        ];

        const totalWorkingDays = uniqueDates.length;


        // ----------------------------------------------------
        // Count this particular student's attendance
        // ----------------------------------------------------
        const present = studentAttendance.filter(
            record => record.status === 'Present'
        ).length;

        const absent = studentAttendance.filter(
            record => record.status === 'Absent'
        ).length;

        const halfDay = studentAttendance.filter(
            record => record.status === 'Half Day'
        ).length;

        const leave = studentAttendance.filter(
            record => record.status === 'Leave'
        ).length;


        // ----------------------------------------------------
        // Attendance percentage
        // Half Day = 0.5 attendance
        // Leave is not counted as present
        // ----------------------------------------------------
        const effectivePresent = present + (halfDay * 0.5);

        const percentage = totalWorkingDays > 0
            ? Math.round((effectivePresent / totalWorkingDays) * 100)
            : 0;


        res.json({
            success: true,

            // Correct working-day count
            totalWorkingDays: totalWorkingDays,

            // This is the student's attendance
            present: present,
            absent: absent,
            halfDay: halfDay,
            leave: leave,

            percentage: percentage,

            // Number of attendance records for THIS student
            markedCount: studentAttendance.length,

            attendance: studentAttendance
        });

    } catch (error) {

        console.error("Attendance summary error:", error);

        res.status(500).json({
            success: false,
            message: "Failed to fetch attendance summary.",
            error: error.message
        });
    }
});


export default Attendance;
export { router };