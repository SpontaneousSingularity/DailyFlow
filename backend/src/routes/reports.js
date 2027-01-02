import { Router } from "express";
import PDFDocument from "pdfkit";
import Task from "../models/Task.js";
import User from "../models/User.js";
import Project from "../models/Project.js";
import { auth, allow } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/error.js";
import { logActivity } from "../middleware/audit.js";
import { sensitiveLimiter } from "../middleware/rateLimit.js";
import { localDate } from "../utils/date.js";
import { addDays, buildCeoAnalytics, generateCeoInsights, resolveReportRange } from "../utils/ceoInsights.js";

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

const REPORT_META = {
  daily: { title: "Daily Executive Brief", fileLabel: "Executive_Brief" },
  weekly: { title: "Weekly Executive Brief", fileLabel: "Weekly_Brief" },
  monthly: { title: "Monthly Executive Brief", fileLabel: "Monthly_Brief" },
  custom: { title: "Custom Period Executive Brief", fileLabel: "Custom_Brief" }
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
    ensureSpace(doc, 118);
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
    if (insight.measure) {
      doc.moveDown(0.1);
      doc.font("Helvetica-Bold").fillColor(COLORS.ink).text("Measure: ", { continued: true });
      doc.font("Helvetica").fillColor(COLORS.body).text(insight.measure, { lineGap: 1.5 });
    }
    doc.moveDown(0.45);

    if (index < ai.insights.length - 1) {
      doc.moveTo(48, doc.y).lineTo(doc.page.width - 48, doc.y).lineWidth(0.5).strokeColor(COLORS.line).stroke();
      doc.moveDown(0.45);
    }
  });
}

function renderDepartmentInsights(doc, ai, analytics) {
  const departments = analytics.departmentInsights || [];
  if (!departments.length) {
    doc.font("Helvetica").fontSize(10).fillColor(COLORS.body).text("No department data was recorded for this report.");
    return;
  }
  const insightByDept = new Map(
    (ai.departmentInsights || []).map((item) => [String(item.department || "").trim().toLowerCase(), item])
  );
  departments.forEach((dept, index) => {
    ensureSpace(doc, 136);
    const insight = insightByDept.get(String(dept.name).trim().toLowerCase());
    const top = doc.y;
    const priority = insight?.priority || "Medium";
    const color = PRIORITY_COLORS[priority] || PRIORITY_COLORS.Medium;
    const label = priority.toUpperCase();

    doc.font("Helvetica-Bold").fontSize(7.5);
    const pillWidth = doc.widthOfString(label) + 13;
    doc.roundedRect(48, top, pillWidth, 14, 7).fill(color);
    doc.fillColor(COLORS.white).font("Helvetica-Bold").fontSize(7.5).text(label, 54.5, top + 3.7, {
      lineBreak: false
    });

    doc.fillColor(COLORS.ink).font("Helvetica-Bold").fontSize(11.5);
    doc.text(dept.name, 48 + pillWidth + 8, top - 1, {
      width: doc.page.width - doc.page.margins.left - doc.page.margins.right - pillWidth - 8
    });
    doc.y = Math.max(doc.y, top + 17);
    doc.x = doc.page.margins.left;

    const participation = dept.headcount
      ? `${dept.submitted}/${dept.headcount} active employees logged work (${dept.participationRate.toFixed(1)}%)`
      : "No active employees assigned";
    const metrics = `${dept.hours.toFixed(2)} h planned (${dept.share.toFixed(1)}% of company hours) · ${dept.tasks} task${dept.tasks === 1 ? "" : "s"} · ${participation}`;
    doc.font("Helvetica").fontSize(8.6).fillColor(COLORS.muted).text(metrics, { lineGap: 1.2 });

    const details = [];
    if (dept.topCategory) {
      details.push(
        `Top category: ${dept.topCategory.name} (${dept.topCategory.hours.toFixed(2)} h, ${dept.topCategory.share.toFixed(1)}%)`
      );
    }
    details.push(
      `Status: ${dept.completedTasks} completed, ${dept.statusCounts["In Progress"]} in progress, ${dept.statusCounts["Not Completed"]} not completed, ${dept.statusCounts.Planned} planned`
    );
    if (dept.headcount) details.push(`Avg ${dept.avgHoursPerEmployee.toFixed(1)} h per employee`);
    doc.text(details.join(" · "), { lineGap: 1.2 });
    doc.moveDown(0.25);

    if (insight) {
      doc.font("Helvetica-Bold").fillColor(COLORS.ink).fontSize(9.1).text("Finding: ", { continued: true });
      doc.font("Helvetica").fillColor(COLORS.body).text(insight.finding, { lineGap: 1.5 });
      doc.moveDown(0.1);
      doc.font("Helvetica-Bold").fillColor(COLORS.teal).text("Action: ", { continued: true });
      doc.font("Helvetica").fillColor(COLORS.body).text(insight.action, { lineGap: 1.5 });
      if (insight.measure) {
        doc.moveDown(0.1);
        doc.font("Helvetica-Bold").fillColor(COLORS.ink).text("Measure: ", { continued: true });
        doc.font("Helvetica").fillColor(COLORS.body).text(insight.measure, { lineGap: 1.5 });
      }
      doc.moveDown(0.5);
    }

    if (index < departments.length - 1) {
      doc.moveTo(48, doc.y).lineTo(doc.page.width - 48, doc.y).lineWidth(0.5).strokeColor(COLORS.line).stroke();
      doc.moveDown(0.5);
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
  sensitiveLimiter,
  asyncHandler(async (req, res) => {
    const range = resolveReportRange({ query: req.query, today: localDate() });
    if (range.error) return res.status(400).json({ message: range.error });
    const { type, startDate, endDate, days } = range;

    // Pattern context: 120 days ending at the report end, always including the whole report period.
    const recentWindowStart = addDays(endDate, -119);
    const historyStart = recentWindowStart < startDate ? recentWindowStart : startDate;
    const [tasks, staff, historyTasks, projects] = await Promise.all([
      Task.find({ date: { $gte: startDate, $lte: endDate } })
        .populate("user", "name department")
        .populate("project", "projectNumber title createdAt active")
        .sort({ date: 1, createdAt: 1 })
        .lean(),
      User.find({ active: true, role: "employee" }).select("_id name department").lean(),
      Task.find({ date: { $gte: historyStart, $lte: endDate } })
        .select("user date title category plannedMinutes status project createdAt")
        .populate("user", "name department")
        .populate("project", "projectNumber title createdAt active")
        .sort({ date: -1, createdAt: 1 })
        .lean(),
      Project.find({ active: true }).select("projectNumber title createdAt active").lean()
    ]);

    const analytics = buildCeoAnalytics({
      date: endDate,
      startDate,
      endDate,
      reportType: type,
      tasks,
      staff,
      historyTasks,
      projects
    });
    const ai = await generateCeoInsights(analytics);
    const { snapshot, categories, departments, participation } = analytics;

    const meta = REPORT_META[type] || REPORT_META.daily;
    const multiDay = days > 1;
    const rangeLabel = multiDay ? `${startDate} to ${endDate} (${days} days)` : startDate;
    const filename =
      type === "daily"
        ? `DailyFlow_CEO_Executive_Brief_${startDate}.pdf`
        : `DailyFlow_CEO_${meta.fileLabel}_${startDate}_to_${endDate}.pdf`;

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);

    const doc = new PDFDocument({ size: "A4", margin: 48, bufferPages: true });
    doc.pipe(res);

    doc.fillColor(COLORS.teal).font("Helvetica-Bold").fontSize(10).text("DAILYFLOW  /  MANAGEMENT INTELLIGENCE");
    doc.moveDown(0.5);
    doc.fillColor(COLORS.ink).font("Helvetica-Bold").fontSize(24).text(meta.title);
    doc
      .fillColor(COLORS.muted)
      .font("Helvetica")
      .fontSize(9)
      .text(`${rangeLabel} · Confidential · Planned work only · AI-assisted insights`);
    doc.moveDown(1.2);

    // Snapshot KPIs
    doc.fillColor(COLORS.ink).font("Helvetica-Bold").fontSize(14).text("Executive snapshot");
    doc.moveDown(0.45);
    const startY = doc.y;
    const gap = 8;
    const contentWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const boxWidth = (contentWidth - gap * 3) / 4;
    drawKpi(doc, 48, startY, boxWidth, "Active employees", snapshot.activeEmployees);
    drawKpi(
      doc,
      48 + (boxWidth + gap),
      startY,
      boxWidth,
      multiDay ? "Employees with entries" : "Sheets submitted",
      `${snapshot.submitted} / ${snapshot.activeEmployees}`
    );
    drawKpi(doc, 48 + (boxWidth + gap) * 2, startY, boxWidth, "Tasks planned", snapshot.tasksPlanned);
    drawKpi(doc, 48 + (boxWidth + gap) * 3, startY, boxWidth, "Planned time", `${snapshot.totalHours.toFixed(1)} h`);
    doc.y = startY + 58;
    doc.x = doc.page.margins.left;
    if (multiDay) {
      doc
        .font("Helvetica")
        .fontSize(8.5)
        .fillColor(COLORS.muted)
        .text(
          `Average ${snapshot.avgDailyHours.toFixed(1)} planned hours per day across ${days} days; entries were logged on ${snapshot.daysCovered} of ${days} days.`
        );
    }

    // AI narrative + actionable insights
    sectionTitle(doc, "AI executive summary & action plan");
    renderInsights(doc, ai);

    // Participation
    sectionTitle(doc, "Planning participation");
    doc.font("Helvetica").fontSize(10).fillColor(COLORS.body);
    const periodPhrase = multiDay ? `between ${startDate} and ${endDate}` : "for this date";
    if (participation.missing === 0) {
      doc.text(
        multiDay
          ? `All ${snapshot.activeEmployees} active employees have at least one task record between ${startDate} and ${endDate}.`
          : `All ${snapshot.activeEmployees} active employees have at least one task record for this date.`
      );
    } else {
      doc.text(
        `${participation.missing} active employee${participation.missing === 1 ? "" : "s"} have no task records ${periodPhrase}. ` +
          "Follow up with the relevant employees or managers."
      );
    }
    if (multiDay) {
      doc.moveDown(0.3);
      doc
        .font("Helvetica")
        .fontSize(10)
        .fillColor(COLORS.body)
        .text(
          `Entries cover ${participation.daysCovered} of ${days} days. On average, ${participation.avgDailySubmitted} of ${snapshot.activeEmployees} employees logged tasks per day (${participation.avgDailySubmissionRate.toFixed(1)}% daily coverage).`
        );
    }
    if (participation.missingEmployees.length) {
      const names = participation.missingEmployees.map((u) => `${u.name} (${u.department})`).join(", ");
      const more = participation.missing > participation.missingEmployees.length ? ", ..." : "";
      doc.moveDown(0.3);
      doc.fillColor(COLORS.muted).fontSize(9).text(`Not submitted: ${names}${more}`);
    }

    // Category breakdown (same math as before: hours to 2 decimals, share to 1 decimal)
    sectionTitle(doc, "Planned work by category");
    const emptyPeriodText = multiDay ? "No tasks were planned in this period." : "No tasks were planned for this date.";
    if (categories.length === 0) {
      doc.font("Helvetica").fontSize(10).fillColor(COLORS.body).text(emptyPeriodText);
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
      doc.font("Helvetica").fontSize(10).fillColor(COLORS.body).text(emptyPeriodText);
    } else {
      for (const d of departments) {
        doc
          .font("Helvetica")
          .fontSize(10)
          .fillColor(COLORS.body)
          .text(`${d.name}: ${d.hours.toFixed(2)} hours (${d.share.toFixed(1)}%)`);
      }
    }

    // Per-department actionable insights with deterministic metrics
    sectionTitle(doc, "Department insights & next actions");
    doc
      .font("Helvetica-Oblique")
      .fontSize(8)
      .fillColor(COLORS.muted)
      .text("Per-department findings, actions and follow-up measures are grounded only in the department metrics shown.");
    doc.moveDown(0.5);
    renderDepartmentInsights(doc, ai, analytics);

    doc.moveDown(1.2);
    doc
      .font("Helvetica-Oblique")
      .fontSize(8)
      .fillColor(COLORS.muted)
      .text(
        "Notes: Main and per-department insights are AI-assisted (with rule-based fallback) and grounded only in the planned work data in this report. " +
          "Planned minutes are self-reported plans, not verified actual time or a measure of individual productivity. " +
          "Status-based delay signals depend on employees updating task status."
      );

    addFooters(doc);

    logActivity("CEO PDF generated", {
      userId: String(req.user._id),
      date: startDate === endDate ? startDate : `${startDate} to ${endDate}`,
      reportType: type,
      startDate,
      endDate,
      days,
      activeEmployees: snapshot.activeEmployees,
      submitted: snapshot.submitted,
      tasks: snapshot.tasksPlanned,
      aiSource: ai.source,
      aiModel: ai.model || null,
      insights: ai.insights.length,
      departmentInsights: (ai.departmentInsights || []).length
    });
    doc.end();
  })
);

export default r;
