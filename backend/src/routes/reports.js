import { Router } from "express";
import PDFDocument from "pdfkit";
import Task from "../models/Task.js";
import User from "../models/User.js";
import { auth, allow } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/error.js";
import { logActivity } from "../middleware/audit.js";
import { localDate } from "../utils/date.js";
import { isValidDate } from "../utils/validate.js";

const r = Router();
r.use(auth, allow("ceo"));

r.get(
  "/ceo.pdf",
  asyncHandler(async (req, res) => {
    const date = req.query.date || localDate();
    if (!isValidDate(date)) return res.status(400).json({ message: "Date must use YYYY-MM-DD." });

    const [tasks, staff] = await Promise.all([
      Task.find({ date }).populate("user", "name department").sort({ createdAt: 1 }),
      User.find({ active: true, role: "employee" }).select("_id name department")
    ]);

    const activeEmployees = staff.length;
    const activeEmployeeIds = new Set(staff.map((u) => String(u._id)));
    const taskUserIds = new Set(tasks.filter((t) => t.user).map((t) => String(t.user._id)));
    const submitted = [...taskUserIds].filter((id) => activeEmployeeIds.has(id)).length;
    const missing = Math.max(0, activeEmployees - submitted);

    const totalMinutes = tasks.reduce((sum, t) => sum + t.plannedMinutes, 0);
    const categories = {};
    for (const t of tasks) {
      const key = t.category || "Uncategorized";
      categories[key] = (categories[key] || 0) + t.plannedMinutes;
    }
    const sortedCategories = Object.entries(categories).sort((a, b) => b[1] - a[1]);

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="DailyFlow_CEO_Executive_Brief_${date}.pdf"`);

    const doc = new PDFDocument({ size: "A4", margin: 48 });
    doc.pipe(res);

    doc.fillColor("#147d83").fontSize(10).text("DAILYFLOW  /  MANAGEMENT INTELLIGENCE");
    doc.moveDown(0.5);
    doc.fillColor("#173b52").fontSize(24).text("Daily Executive Brief");
    doc.fillColor("#627583").fontSize(9).text(`${date} · Confidential · Planned work only`);
    doc.moveDown(1.5);

    doc.fillColor("#173b52").fontSize(15).text("Executive snapshot");
    doc.moveDown(0.5);
    doc
      .fillColor("#243746")
      .fontSize(10)
      .text(
        `Active employees: ${activeEmployees}    Employees with tasks: ${submitted}    ` +
          `Tasks planned: ${tasks.length}    Planned time: ${(totalMinutes / 60).toFixed(1)} hours`
      );
    doc.moveDown();

    doc.fontSize(15).fillColor("#173b52").text("Planning participation");
    doc.moveDown(0.4);
    doc
      .fontSize(10)
      .fillColor("#243746")
      .text(
        `${missing} active employee${missing === 1 ? "" : "s"} have no task records for this date. ` +
          "Follow up with the relevant employees or managers."
      );
    doc.moveDown();

    doc.fontSize(15).fillColor("#173b52").text("Planned work overview");
    doc.moveDown(0.4);
    if (sortedCategories.length === 0) {
      doc.fontSize(10).fillColor("#243746").text("No tasks were planned for this date.");
    } else {
      for (const [category, minutes] of sortedCategories) {
        const share = totalMinutes ? ((minutes / totalMinutes) * 100).toFixed(1) : "0.0";
        doc
          .fontSize(10)
          .fillColor("#243746")
          .text(`${category}: ${(minutes / 60).toFixed(2)} hours (${share}%)`);
      }
    }
    doc.moveDown();

    doc.fontSize(15).fillColor("#173b52").text("Management follow-up");
    doc.moveDown(0.4);
    doc
      .fontSize(10)
      .fillColor("#243746")
      .text(
        "Review missing submissions and coordinate work where needed. This report uses planned minutes, " +
          "which are not verified actual time or a measure of individual productivity. AI-generated " +
          "recommendations will be added only when supported by sufficient evidence."
      );
    doc.moveDown(2);
    doc.fontSize(8).fillColor("#627583").text("DAILYFLOW · CEO EXECUTIVE BRIEF ONLY");

    logActivity("CEO PDF generated", {
      userId: String(req.user._id),
      date,
      activeEmployees,
      submitted,
      tasks: tasks.length
    });
    doc.end();
  })
);

export default r;
