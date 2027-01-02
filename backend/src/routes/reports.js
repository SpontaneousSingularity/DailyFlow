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

const TABLE_PAD_X = 4;
const TABLE_PAD_Y = 4;
const TABLE_HEADER_SIZE = 6.9;
const TABLE_LINE_GAP = 1.15;

function normalizeTableCell(cell) {
  if (cell && typeof cell === "object" && !Array.isArray(cell)) {
    if (cell.pill) return cell;
    if (Array.isArray(cell.parts)) return cell;
  }
  if (Array.isArray(cell)) return { parts: cell };
  return { parts: [{ text: cell == null || cell === "" ? "-" : String(cell) }] };
}

function tableCellPart(rawPart) {
  const part = typeof rawPart === "string" ? { text: rawPart } : rawPart || {};
  return {
    text: String(part.text ?? ""),
    font: part.font || "Helvetica",
    size: part.size || 7.8,
    color: part.color || COLORS.body,
    lineGap: part.lineGap ?? TABLE_LINE_GAP,
    mt: part.mt || 0
  };
}

function measureTableCell(doc, cell, innerWidth) {
  const normalized = normalizeTableCell(cell);
  if (normalized.pill) return 13;
  let height = 0;
  normalized.parts.forEach((rawPart, index) => {
    const part = tableCellPart(rawPart);
    if (index > 0) height += part.mt;
    if (!part.text) return;
    height += doc.font(part.font).fontSize(part.size).heightOfString(part.text, {
      width: innerWidth,
      lineGap: part.lineGap
    });
  });
  return Math.max(height, 12);
}

function drawTableCell(doc, cell, x, y, width, innerWidth) {
  const normalized = normalizeTableCell(cell);
  if (normalized.pill) {
    const label = String(normalized.pill).toUpperCase();
    const size = 6.3;
    doc.font("Helvetica-Bold").fontSize(size);
    const pillWidth = Math.min(innerWidth, doc.widthOfString(label) + 8);
    doc
      .roundedRect(x + TABLE_PAD_X, y + 1, pillWidth, 13, 6.5)
      .fill(PRIORITY_COLORS[normalized.pill] || PRIORITY_COLORS.Medium);
    doc.fillColor(COLORS.white).font("Helvetica-Bold").fontSize(size).text(label, x + TABLE_PAD_X + 4, y + 3.6, {
      lineBreak: false
    });
    return;
  }

  let cursor = y;
  normalized.parts.forEach((rawPart, index) => {
    const part = tableCellPart(rawPart);
    if (index > 0) cursor += part.mt;
    if (!part.text) return;
    doc.font(part.font).fontSize(part.size).fillColor(part.color);
    doc.text(part.text, x + TABLE_PAD_X, cursor, { width: innerWidth, lineGap: part.lineGap });
    cursor += doc.heightOfString(part.text, { width: innerWidth, lineGap: part.lineGap });
  });
}

function drawTableHeader(doc, columns, left, totalWidth) {
  const height = 20;
  const top = doc.y;
  doc.rect(left, top, totalWidth, height).fill(COLORS.ink);
  let x = left;
  columns.forEach((col) => {
    doc
      .fillColor(COLORS.white)
      .font("Helvetica-Bold")
      .fontSize(TABLE_HEADER_SIZE)
      .text(col.header.toUpperCase(), x + TABLE_PAD_X, top + 6.6, {
        width: col.width - TABLE_PAD_X * 2,
        lineBreak: false
      });
    x += col.width;
  });
  doc.y = top + height;
  doc.x = left;
  return height;
}

function renderTable(doc, columns, rows) {
  const left = doc.page.margins.left;
  const totalWidth = columns.reduce((sum, col) => sum + col.width, 0);
  const bottomLimit = () => doc.page.height - doc.page.margins.bottom - 20;
  drawTableHeader(doc, columns, left, totalWidth);

  rows.forEach((row, rowIndex) => {
    const cells = columns.map((col, index) => normalizeTableCell(row[index]));
    const contentHeight = Math.max(
      ...cells.map((cell, index) => measureTableCell(doc, cell, columns[index].width - TABLE_PAD_X * 2)),
      12
    );
    const rowHeight = contentHeight + TABLE_PAD_Y * 2;

    if (doc.y + rowHeight > bottomLimit()) {
      doc.addPage();
      drawTableHeader(doc, columns, left, totalWidth);
    }

    const top = doc.y;
    if (rowIndex % 2 === 1) {
      doc.rect(left, top, totalWidth, rowHeight).fill(COLORS.soft);
    }

    let x = left;
    cells.forEach((cell, index) => {
      const width = columns[index].width;
      drawTableCell(doc, cell, x, top + TABLE_PAD_Y, width, width - TABLE_PAD_X * 2);
      if (index > 0) {
        doc.lineWidth(0.4).strokeColor(COLORS.line).moveTo(x, top).lineTo(x, top + rowHeight).stroke();
      }
      x += width;
    });

    doc
      .lineWidth(0.4)
      .strokeColor(COLORS.line)
      .moveTo(left, top + rowHeight)
      .lineTo(left + totalWidth, top + rowHeight)
      .stroke();
    doc.y = top + rowHeight;
    doc.x = left;
  });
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

  const columns = [
    { header: "Priority", width: 46 },
    { header: "Insight", width: 88 },
    { header: "Finding", width: 142 },
    { header: "Action", width: 133 },
    { header: "Measure", width: 90 }
  ];
  const rows = ai.insights.map((insight, index) => [
    { pill: insight.priority || "Medium" },
    [{ text: `${index + 1}. ${insight.title}`, font: "Helvetica-Bold", color: COLORS.ink, size: 7.8 }],
    insight.finding,
    insight.action,
    [{ text: insight.measure || "-", size: 7.4, color: COLORS.muted }]
  ]);
  renderTable(doc, columns, rows);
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
  const columns = [
    { header: "Department", width: 66 },
    { header: "Priority", width: 46 },
    { header: "Key numbers", width: 112 },
    { header: "Finding", width: 120 },
    { header: "Action & measure", width: 155 }
  ];
  const rows = departments.map((dept) => {
    const insight = insightByDept.get(String(dept.name).trim().toLowerCase()) || {};
    const keyParts = [
      { text: `${dept.hours.toFixed(2)} h (${dept.share.toFixed(1)}% of hours)`, size: 7.2 },
      {
        text: `${dept.tasks} task${dept.tasks === 1 ? "" : "s"} · ${
          dept.headcount
            ? `${dept.submitted}/${dept.headcount} logged (${dept.participationRate.toFixed(1)}%)`
            : "No active employees"
        }`,
        size: 7.2,
        mt: 1.5
      },
      {
        text: `${dept.completedTasks} completed · ${dept.openTasks} open · ${dept.statusCounts.Planned} planned`,
        size: 7.1,
        color: COLORS.muted,
        mt: 1.5
      }
    ];
    if (dept.topCategory) {
      keyParts.push({
        text: `Top: ${dept.topCategory.name} (${dept.topCategory.share.toFixed(1)}%, ${dept.topCategory.hours.toFixed(1)} h)`,
        size: 7.1,
        color: COLORS.muted,
        mt: 1.5
      });
    }
    return [
      [{ text: dept.name, font: "Helvetica-Bold", color: COLORS.ink, size: 7.8 }],
      { pill: insight.priority || "Medium" },
      keyParts,
      insight.finding || "-",
      [
        { text: insight.action || "-", size: 7.8 },
        { text: `Measure: ${insight.measure || "-"}`, size: 7.2, color: COLORS.muted, mt: 2 }
      ]
    ];
  });
  renderTable(doc, columns, rows);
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
    const { snapshot, categories, participation } = analytics;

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
