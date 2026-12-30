import { Router } from "express";
import PDFDocument from "pdfkit";
import Task from "../models/Task.js";
import User from "../models/User.js";
import Project from "../models/Project.js";
import { auth, allow } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/error.js";
import { logActivity } from "../middleware/audit.js";
import { localDate } from "../utils/date.js";
import { isValidDate } from "../utils/validate.js";
import { addDays, buildCeoAnalytics, generateCeoInsights } from "../utils/ceoInsights.js";

const r = Router();
r.use(auth, allow("ceo"));

const COLORS = {
  ink: "#173b52",
  body: "#243746",
  muted: "#627583",
  teal: "#147d83",
  line: "#d9e2ea",
  soft: "#f4f7fa",
  white: "#ffffff"
};

const PRIORITY_COLORS = {
  High: "#b42318",
  Medium: "#b54708",
  Low: "#147d83"
};

function sectionTitle(doc, text) {
  if (doc.y > 700) doc.addPage();
  doc.moveDown(0.8);
  doc.fillColor(COLORS.ink).font("Helvetica-Bold").fontSize(14).text(text);
  doc.moveDown(0.35);
}

function ensureSpace(doc, needed = 72) {
  if (doc.y + needed > doc.page.height - doc.page.margins.bottom - 20) doc.addPage();
}

function drawKpi(doc, x, y, w, label, value) {
  doc.roundedRect(x, y, w, 48, 8).fillAndStroke(COLORS.soft, COLORS.line);
  doc.fillColor(COLORS.muted).font("Helvetica").fontSize(7.5).text(label.toUpperCase(), x + 9, y + 8, {
    width: w - 18,
    lineBreak: false
  });
  doc.fillColor(COLORS.ink).font("Helvetica-Bold").fontSize(14).text(String(value), x + 9, y + 21, {
    width: w - 18,
    lineBreak: false
  });
}

function renderInsights(doc, ai) {
  const sourceLabel =
    ai.source === "ai"
      ? "AI-generated from the planned work data in this report."
      : "AI was unavailable; showing rule-based highlights from the same data.";
  doc.font("Helvetica-Oblique").fontSize(8).fillColor(COLORS.muted).text(sourceLabel);
  doc.moveDown(0.35);
  doc.font("Helvetica").fontSize(10.3).fillColor(COLORS.body).text(ai.summary, { lineGap: 2 });
  doc.moveDown(0.8);

  doc.fillColor(COLORS.ink).font("Helvetica-Bold").fontSize(12).text("Actionable insights");
  doc.moveDown(0.35);

  ai.insights.forEach((insight, index) => {
    ensureSpace(doc, 96);
    const top = doc.y;
    const color = PRIORITY_COLORS[insight.priority] || PRIORITY_COLORS.Medium;
    const label = String(insight.priority || "Medium").toUpperCase();

    doc.font("Helvetica-Bold").fontSize(7.5);
    const pillWidth = doc.widthOfString(label) + 13;
    doc.roundedRect(48, top, pillWidth, 14, 7).fill(color);
    doc.fillColor(COLORS.white).font("Helvetica-Bold").fontSize(7.5).text(label, 48 + 6.5, top + 3.7, {
      lineBreak: false
    });

    doc.fillColor(COLORS.ink).font("Helvetica-Bold").fontSize(10.5);
    doc.text(`${index + 1}. ${insight.title}`, 48 + pillWidth + 8, top, {
      width: doc.page.width - doc.page.margins.left - doc.page.margins.right - pillWidth - 8
    });
    doc.y = Math.max(doc.y, top + 17);
    doc.x = doc.page.margins.left;

    doc.fontSize(9.2).fillColor(COLORS.body);
    doc.font("Helvetica-Bold").fillColor(COLORS.ink).text("Finding: ", { continued: true });
    doc.font("Helvetica").fillColor(COLORS.body).text(insight.finding, { lineGap: 1.5 });
    doc.moveDown(0.15);
    doc.font("Helvetica-Bold").fillColor(COLORS.teal).text("Action: ", { continued: true });
    doc.font("Helvetica").fillColor(COLORS.body).text(insight.action, { lineGap: 1.5 });
    doc.moveDown(0.45);

    if (index < ai.insights.length - 1) {
      doc.moveTo(48, doc.y).lineTo(doc.page.width - 48, doc.y).lineWidth(0.5).strokeColor(COLORS.line).stroke();
      doc.moveDown(0.45);
    }
  });
}

function addFooters(doc) {
  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(range.start + i);
    const bottomMargin = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc
      .fillColor(COLORS.muted)
      .font("Helvetica")
      .fontSize(7.8)
      .text(
        `DAILYFLOW · CEO EXECUTIVE BRIEF · CONFIDENTIAL · PAGE ${i + 1} OF ${range.count}`,
        48,
        doc.page.height - 32,
        { width: doc.page.width - 96, align: "center", lineBreak: false }
      );
    doc.page.margins.bottom = bottomMargin;
  }
}

r.get(
  "/ceo.pdf",
  asyncHandler(async (req, res) => {
    const date = req.query.date || localDate();
    if (!isValidDate(date)) return res.status(400).json({ message: "Date must use YYYY-MM-DD." });

    const windowStart = addDays(date, -119);
    const [tasks, staff, historyTasks, projects] = await Promise.all([
      Task.find({ date })
        .populate("user", "name department")
        .populate("project", "projectNumber title createdAt active")
        .sort({ createdAt: 1 })
        .lean(),
      User.find({ active: true, role: "employee" }).select("_id name department").lean(),
      Task.find({ date: { $gte: windowStart, $lte: date } })
        .select("user date title category plannedMinutes status project createdAt")
        .populate("user", "name department")
        .populate("project", "projectNumber title createdAt active")
        .sort({ date: -1, createdAt: 1 })
        .limit(6000)
        .lean(),
      Project.find({ active: true }).select("projectNumber title createdAt active").lean()
    ]);

    const analytics = buildCeoAnalytics({ date, tasks, staff, historyTasks, projects });
    const ai = await generateCeoInsights(analytics);
    const { snapshot, categories, departments, participation } = analytics;

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="DailyFlow_CEO_Executive_Brief_${date}.pdf"`);

    const doc = new PDFDocument({ size: "A4", margin: 48, bufferPages: true });
    doc.pipe(res);

    doc.fillColor(COLORS.teal).font("Helvetica-Bold").fontSize(10).text("DAILYFLOW  /  MANAGEMENT INTELLIGENCE");
    doc.moveDown(0.5);
    doc.fillColor(COLORS.ink).font("Helvetica-Bold").fontSize(24).text("Daily Executive Brief");
    doc
      .fillColor(COLORS.muted)
      .font("Helvetica")
      .fontSize(9)
      .text(`${date} · Confidential · Planned work only · AI-assisted insights`);
    doc.moveDown(1.2);

    // Snapshot KPIs
    doc.fillColor(COLORS.ink).font("Helvetica-Bold").fontSize(14).text("Executive snapshot");
    doc.moveDown(0.45);
    const startY = doc.y;
    const gap = 8;
    const contentWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const boxWidth = (contentWidth - gap * 3) / 4;
    drawKpi(doc, 48, startY, boxWidth, "Active employees", snapshot.activeEmployees);
    drawKpi(doc, 48 + (boxWidth + gap), startY, boxWidth, "Sheets submitted", `${snapshot.submitted} / ${snapshot.activeEmployees}`);
    drawKpi(doc, 48 + (boxWidth + gap) * 2, startY, boxWidth, "Tasks planned", snapshot.tasksPlanned);
    drawKpi(doc, 48 + (boxWidth + gap) * 3, startY, boxWidth, "Planned time", `${snapshot.totalHours.toFixed(1)} h`);
    doc.y = startY + 58;
    doc.x = doc.page.margins.left;

    // AI narrative + actionable insights
    sectionTitle(doc, "AI executive summary & action plan");
    renderInsights(doc, ai);

    // Participation
    sectionTitle(doc, "Planning participation");
    doc.font("Helvetica").fontSize(10).fillColor(COLORS.body);
    if (participation.missing === 0) {
      doc.text(`All ${snapshot.activeEmployees} active employees have at least one task record for this date.`);
    } else {
      doc.text(
        `${participation.missing} active employee${participation.missing === 1 ? "" : "s"} have no task records for this date. ` +
          "Follow up with the relevant employees or managers."
      );
      if (participation.missingEmployees.length) {
        const names = participation.missingEmployees.map((u) => `${u.name} (${u.department})`).join(", ");
        const more = participation.missing > participation.missingEmployees.length ? ", …" : "";
        doc.moveDown(0.3);
        doc.fillColor(COLORS.muted).fontSize(9).text(`Not submitted: ${names}${more}`);
      }
    }

    // Category breakdown (same math as before: hours to 2 decimals, share to 1 decimal)
    sectionTitle(doc, "Planned work by category");
    if (categories.length === 0) {
      doc.font("Helvetica").fontSize(10).fillColor(COLORS.body).text("No tasks were planned for this date.");
    } else {
      for (const c of categories) {
        doc
          .font("Helvetica")
          .fontSize(10)
          .fillColor(COLORS.body)
          .text(`${c.name}: ${c.hours.toFixed(2)} hours (${c.share.toFixed(1)}%)`);
      }
    }

    // Department breakdown (same math as categories)
    sectionTitle(doc, "Planned work by department");
    if (departments.length === 0) {
      doc.font("Helvetica").fontSize(10).fillColor(COLORS.body).text("No tasks were planned for this date.");
    } else {
      for (const d of departments) {
        doc
          .font("Helvetica")
          .fontSize(10)
          .fillColor(COLORS.body)
          .text(`${d.name}: ${d.hours.toFixed(2)} hours (${d.share.toFixed(1)}%)`);
      }
    }

    doc.moveDown(1.2);
    doc
      .font("Helvetica-Oblique")
      .fontSize(8)
      .fillColor(COLORS.muted)
      .text(
        "Notes: Insights are AI-assisted and grounded only in the planned work data in this report. Planned minutes are " +
          "self-reported plans, not verified actual time or a measure of individual productivity. Status-based delay " +
          "signals depend on employees updating task status."
      );

    addFooters(doc);

    logActivity("CEO PDF generated", {
      userId: String(req.user._id),
      date,
      activeEmployees: snapshot.activeEmployees,
      submitted: snapshot.submitted,
      tasks: snapshot.tasksPlanned,
      aiSource: ai.source,
      aiModel: ai.model || null,
      insights: ai.insights.length
    });
    doc.end();
  })
);

export default r;
