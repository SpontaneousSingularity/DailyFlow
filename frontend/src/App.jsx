import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  Bell,
  BookmarkPlus,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock3,
  Copy,
  Download,
  Edit3,
  Eye,
  EyeOff,
  FileText,
  FolderKanban,
  HardDrive,
  KeyRound,
  Layers,
  ListChecks,
  Loader2,
  LockKeyhole,
  LogOut,
  Mail,
  Menu,
  Moon,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Sun,
  Target,
  Timer,
  Trash2,
  Undo2,
  Unlock,
  Upload,
  UserPlus,
  UserRound,
  Users,
  X
} from "lucide-react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { api, getToken, setAuthToken } from "./api";

const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());

function initialDate() {
  const fromUrl = new URLSearchParams(window.location.search).get("date");
  return fromUrl && /^\d{4}-\d{2}-\d{2}$/.test(fromUrl) ? fromUrl : today();
}

const CATEGORIES = ["Assignment", "Routine", "External Meeting", "Internal Meeting", "Learning", "Other"];
const STATUSES = ["Planned", "In Progress", "Completed", "Not Completed"];

const newTask = () => ({
  title: "",
  category: "Assignment",
  plannedMinutes: 30,
  startTime: "",
  endTime: "",
  withPeople: "",
  withUserIds: [],
  withDepartmentId: "",
  project: "",
  status: "Planned"
});
const blankEmployee = { name: "", email: "", password: "DemoPass123", role: "employee", department: "", company: "" };
const blankProject = { projectNumber: "", title: "", people: [], ownerUserId: "" };
const blankDepartment = { name: "", initial: "" };
const blankCompany = { name: "", prefix: "" };

const TAB_META = {
  plan: { title: "Daily plan", subtitle: "Plan and review your work for the selected day." },
  inbox: {
    title: "Notifications & requests",
    subtitle: "Work requests, department announcements and task assignments in one place."
  },
  sheet: { title: "Sheet dashboard", subtitle: "Review and maintain any employee's planning sheet." },
  employees: { title: "Employee management", subtitle: "Create accounts, assign roles and manage access." },
  projects: { title: "Project directory", subtitle: "Project numbers, titles and the people involved." },
  directories: {
    title: "Project directories",
    subtitle: "One NAS directory per person, searchable by person and project ID."
  },
  profile: { title: "My profile", subtitle: "Your account details, login password and personal NAS directory." },
  overview: { title: "Management overview", subtitle: "A quick factual snapshot of planned work for the selected day." },
  workflow: { title: "Task workflow", subtitle: "Move work through planned, in progress and completed stages." }
};

const TAB_PATHS = {
  plan: "/plan",
  inbox: "/inbox",
  sheet: "/sheet",
  employees: "/employees",
  projects: "/projects",
  directories: "/directories",
  profile: "/profile",
  overview: "/overview",
  workflow: "/workflow"
};
const PATH_TO_TAB = Object.fromEntries(Object.entries(TAB_PATHS).map(([id, path]) => [path, id]));
const TAB_ROLES = {
  plan: null,
  inbox: null,
  projects: null,
  profile: null,
  overview: ["admin", "ceo"],
  workflow: null,
  sheet: ["admin"],
  employees: ["admin"],
  directories: ["admin"]
};

function tabFromPathname(pathname) {
  const normalized = pathname && pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  return PATH_TO_TAB[normalized] || null;
}

function canAccessTab(role, tabId) {
  const allowed = TAB_ROLES[tabId];
  return !allowed || allowed.includes(role);
}

function postLoginTarget(from, role) {
  if (typeof from !== "string" || !from.startsWith("/") || from.startsWith("//")) return "/plan";
  try {
    const url = new URL(from, window.location.origin);
    const routeTab = tabFromPathname(url.pathname);
    if (routeTab && canAccessTab(role, routeTab)) return `${url.pathname}${url.search}`;
  } catch {
    /* invalid target */
  }
  return "/plan";
}

function newDate(date, days) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function reportRange(type, date, start, end) {
  if (type === "weekly") return { start: newDate(date, -6), end: date };
  if (type === "monthly") return { start: newDate(date, -29), end: date };
  if (type === "custom") return { start, end };
  return { start: date, end: date };
}

function isValidDateStr(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function safeError(err) {
  const message = err && typeof err.message === "string" ? err.message.trim() : "";
  if (err && err.status >= 500) return "Something went wrong on the server. Please try again.";
  if (err && err.status === 0) return "Cannot reach the server. Check your connection and try again.";
  if (!message || message.length > 240 || /[\r\n<>]/.test(message)) {
    return "Something went wrong. Please check the form and try again.";
  }
  return message;
}

function daySpan(start, end) {
  const a = Date.parse(`${start}T00:00:00Z`);
  const b = Date.parse(`${end}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.round((b - a) / 86400000) + 1;
}

function formatLongDate(value) {
  try {
    return new Intl.DateTimeFormat("en-IN", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: "UTC"
    }).format(new Date(`${value}T00:00:00Z`));
  } catch {
    return value;
  }
}

function statusClass(status) {
  return String(status || "Planned").toLowerCase().replace(/\s+/g, "-");
}

/** Converts stored times like "09:10 am" or "09:10" to the HTML time input value "09:10". */
function toTimeInput(value) {
  const s = String(value || "").trim();
  if (!s) return "";
  const twelve = s.match(/^(\d{1,2}):(\d{2})\s*([ap])\.?m\.?$/i);
  if (twelve) {
    let hour = Number(twelve[1]);
    const minute = twelve[2];
    if (hour < 1 || hour > 12) return "";
    if (hour === 12) hour = 0;
    if (twelve[3].toLowerCase() === "p") hour += 12;
    return `${String(hour).padStart(2, "0")}:${minute}`;
  }
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(s) ? s : "";
}

/** Returns minutes between two HH:MM values when end is after start, otherwise null. */
function durationMinutes(startTime, endTime) {
  const start = toTimeInput(startTime);
  const end = toTimeInput(endTime);
  if (!start || !end) return null;
  const toMinutes = (value) => {
    const [hours, minutes] = value.split(":").map(Number);
    return hours * 60 + minutes;
  };
  const diff = toMinutes(end) - toMinutes(start);
  return diff > 0 ? diff : null;
}

function parseCSV(text) {
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n") {
      row.push(cell.replace(/\r$/, ""));
      if (row.some((x) => x.trim())) rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  row.push(cell.replace(/\r$/, ""));
  if (row.some((x) => x.trim())) rows.push(row);
  if (rows.length < 2) return [];
  const headers = rows[0].map((x) => x.trim().replace(/^\uFEFF/, ""));
  return rows.slice(1).map((r) => Object.fromEntries(headers.map((h, i) => [h, (r[i] || "").trim()])));
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** Copies text using the async Clipboard API and falls back for plain-HTTP LAN sessions. */
async function copyToClipboard(text) {
  const value = String(text ?? "");
  if (navigator.clipboard?.writeText && window.isSecureContext) {
    await navigator.clipboard.writeText(value);
    return true;
  }
  const area = document.createElement("textarea");
  area.value = value;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.left = "-9999px";
  area.style.top = "0";
  document.body.appendChild(area);
  area.select();
  let copied = false;
  try {
    copied = document.execCommand("copy");
  } finally {
    area.remove();
  }
  return copied;
}

function ProjectPicker({ value, projects, onChange, disabled }) {
  const options = useMemo(
    () => [
      { value: "", label: "No project" },
      ...(projects || []).map((p) => ({
        value: String(p._id),
        label: `${p.projectNumber} — ${p.title}`,
        projectNumber: String(p.projectNumber || "")
      }))
    ],
    [projects]
  );
  const selectedOption = options.find((o) => o.value === String(value || ""));
  const selectedLabel = selectedOption?.value ? selectedOption.label : "";
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState(selectedLabel);
  const [activeIndex, setActiveIndex] = useState(-1);

  useEffect(() => {
    setQuery(selectedLabel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, projects]);

  const term = open && query.trim().toLowerCase() !== selectedLabel.toLowerCase() ? query.trim().toLowerCase() : "";
  const filtered = useMemo(() => {
    if (!term) return options;
    return options.filter((o) =>
      o.value ? o.label.toLowerCase().includes(term) || o.projectNumber.toLowerCase().includes(term) : "no project".includes(term)
    );
  }, [options, term]);

  function close() {
    setOpen(false);
    setActiveIndex(-1);
  }

  function choose(next) {
    const option = options.find((o) => o.value === String(next || ""));
    onChange(next);
    setQuery(option?.value ? option.label : "");
    close();
  }

  function restore() {
    setQuery(selectedLabel);
    close();
  }

  function commitTyped() {
    const raw = query.trim().toLowerCase();
    if (!raw) return choose("");
    const match =
      options.find((o) => o.value && o.label.toLowerCase() === raw) ||
      options.find((o) => o.value && o.projectNumber.toLowerCase() === raw);
    if (match) return choose(match.value);
    restore();
  }

  function handleKeyDown(e) {
    if (disabled) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        setActiveIndex(filtered.length ? 0 : -1);
        return;
      }
      setActiveIndex((i) => (filtered.length ? (i + 1) % filtered.length : -1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        setActiveIndex(filtered.length ? filtered.length - 1 : -1);
        return;
      }
      setActiveIndex((i) => (filtered.length ? (i <= 0 ? filtered.length - 1 : i - 1) : -1));
    } else if (e.key === "Enter" && open) {
      e.preventDefault();
      if (filtered[activeIndex]) choose(filtered[activeIndex].value);
      else if (filtered.length === 1) choose(filtered[0].value);
      else commitTyped();
    } else if (e.key === "Escape" && open) {
      e.preventDefault();
      restore();
    }
  }

  return (
    <div className="suggestion-wrap department-picker project-picker">
      <input
        id="task-project"
        autoComplete="off"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls="task-project-options"
        aria-activedescendant={
          activeIndex >= 0 && filtered[activeIndex] ? `task-project-option-${activeIndex}` : undefined
        }
        placeholder="Search project ID or title"
        value={query}
        disabled={disabled}
        onFocus={() => {
          if (disabled) return;
          setOpen(true);
          setActiveIndex(-1);
        }}
        onChange={(e) => {
          if (disabled) return;
          setQuery(e.target.value);
          setOpen(true);
          setActiveIndex(-1);
        }}
        onKeyDown={handleKeyDown}
        onBlur={() => {
          if (open) commitTyped();
        }}
      />
      {open && !disabled && (
        <div className="suggestion-menu" id="task-project-options" role="listbox">
          {filtered.length === 0 && (
            <div className="suggestion-state">No projects match "{query.trim()}".</div>
          )}
          {filtered.map((o, idx) => (
            <button
              type="button"
              role="option"
              id={`task-project-option-${idx}`}
              aria-selected={o.value === String(value || "")}
              key={o.value || "__none"}
              className={`suggestion-item ${idx === activeIndex ? "active" : ""}`}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setActiveIndex(idx)}
              onClick={() => choose(o.value)}
            >
              <span>{o.label}</span>
              {o.value === String(value || "") && <small>Selected</small>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function DepartmentPicker({ value, departments, onChange }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState(value || "");
  const [activeIndex, setActiveIndex] = useState(-1);

  useEffect(() => {
    setQuery(value || "");
  }, [value]);

  const options = useMemo(() => {
    const names = [
      ...new Set(
        (departments || [])
          .map((d) => (typeof d === "string" ? d : d.name))
          .map((name) => String(name || "").trim())
          .filter(Boolean)
      )
    ];
    const current = String(value || "").trim();
    if (current && !names.some((name) => name.toLowerCase() === current.toLowerCase())) {
      names.unshift(current);
    }
    return [{ value: "", label: "No department" }, ...names.map((name) => ({ value: name, label: name }))];
  }, [departments, value]);

  const term = open && query !== (value || "") ? query.trim().toLowerCase() : "";
  const filtered = useMemo(() => {
    if (!term) return options;
    return options.filter((o) =>
      o.value ? o.label.toLowerCase().includes(term) : "no department".includes(term)
    );
  }, [options, term]);

  function close() {
    setOpen(false);
    setActiveIndex(-1);
  }

  function choose(next) {
    onChange(next);
    setQuery(next);
    close();
  }

  function restore() {
    setQuery(value || "");
    close();
  }

  function commitTyped() {
    const raw = query.trim();
    const selectedValue = value || "";
    if (raw.toLowerCase() === selectedValue.toLowerCase()) return restore();
    if (!raw) return choose("");
    const match = options.find((o) => o.value && o.label.toLowerCase() === raw.toLowerCase());
    if (match) return choose(match.value);
    restore();
  }

  function handleKeyDown(e) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        setActiveIndex(filtered.length ? 0 : -1);
        return;
      }
      setActiveIndex((i) => (filtered.length ? (i + 1) % filtered.length : -1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        setActiveIndex(filtered.length ? filtered.length - 1 : -1);
        return;
      }
      setActiveIndex((i) => (filtered.length ? (i <= 0 ? filtered.length - 1 : i - 1) : -1));
    } else if (e.key === "Enter" && open) {
      e.preventDefault();
      if (filtered[activeIndex]) choose(filtered[activeIndex].value);
      else if (filtered.length === 1) choose(filtered[0].value);
      else commitTyped();
    } else if (e.key === "Escape" && open) {
      e.preventDefault();
      restore();
    }
  }

  return (
    <div className="suggestion-wrap department-picker">
      <input
        id="employee-department"
        autoComplete="off"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls="employee-department-options"
        aria-activedescendant={
          activeIndex >= 0 && filtered[activeIndex] ? `employee-department-option-${activeIndex}` : undefined
        }
        placeholder="Search or pick a department"
        value={query}
        onFocus={() => {
          setOpen(true);
          setActiveIndex(-1);
        }}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
          setActiveIndex(-1);
        }}
        onKeyDown={handleKeyDown}
        onBlur={() => {
          if (open) commitTyped();
        }}
      />
      {open && (
        <div className="suggestion-menu" id="employee-department-options" role="listbox">
          {filtered.length === 0 && (
            <div className="suggestion-state">No departments match “{query.trim()}”.</div>
          )}
          {filtered.map((o, idx) => (
            <button
              type="button"
              role="option"
              id={`employee-department-option-${idx}`}
              aria-selected={o.value === (value || "")}
              key={o.value || "__none"}
              className={`suggestion-item ${idx === activeIndex ? "active" : ""}`}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setActiveIndex(idx)}
              onClick={() => choose(o.value)}
            >
              <span>{o.label}</span>
              {o.value === (value || "") && <small>Selected</small>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function CoworkerPicker({
  selectedIds,
  people,
  onChange,
  disabled,
  placeholder = "Search people by name or department",
  disabledPlaceholder = "Working with is unavailable"
}) {
  const selectedSet = useMemo(() => new Set((selectedIds || []).map(String)), [selectedIds]);
  const selectedPeople = useMemo(
    () => (people || []).filter((person) => selectedSet.has(String(person._id))),
    [people, selectedSet]
  );
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(-1);
  const wrapRef = useRef(null);

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return people || [];
    return (people || []).filter((person) =>
      [person.name, person.department, person.company]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(term))
    );
  }, [people, query]);

  useEffect(() => {
    setActiveIndex(-1);
  }, [query, open]);

  useEffect(() => {
    if (disabled) {
      setOpen(false);
      setQuery("");
      setActiveIndex(-1);
    }
  }, [disabled]);

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target)) {
        setOpen(false);
        setQuery("");
        setActiveIndex(-1);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  function close() {
    setOpen(false);
    setQuery("");
    setActiveIndex(-1);
  }

  function toggle(id) {
    const key = String(id);
    const current = (selectedIds || []).map(String);
    const next = selectedSet.has(key)
      ? current.filter((entry) => entry !== key)
      : [...current, key];
    onChange([...new Set(next)]);
  }

  function choose(id) {
    toggle(id);
    setQuery("");
    setActiveIndex(-1);
  }

  function handleKeyDown(e) {
    if (disabled) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        setActiveIndex(filtered.length ? 0 : -1);
        return;
      }
      setActiveIndex((i) => (filtered.length ? (i + 1) % filtered.length : -1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        setActiveIndex(filtered.length ? filtered.length - 1 : -1);
        return;
      }
      setActiveIndex((i) => (filtered.length ? (i <= 0 ? filtered.length - 1 : i - 1) : -1));
    } else if (e.key === "Enter" && open) {
      e.preventDefault();
      const choice = filtered[activeIndex] || (filtered.length === 1 ? filtered[0] : null);
      if (choice) choose(choice._id);
    } else if (e.key === "Escape" && open) {
      e.preventDefault();
      close();
    }
  }

  return (
    <div className="coworker-picker">
      <div className="suggestion-wrap coworker-search" ref={wrapRef}>
        <Search size={15} aria-hidden="true" />
        <input
          id="task-working-with"
          autoComplete="off"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls="task-working-with-options"
          aria-activedescendant={
            activeIndex >= 0 && filtered[activeIndex]
              ? `task-working-with-option-${activeIndex}`
              : undefined
          }
          placeholder={
            disabled
              ? disabledPlaceholder
              : selectedPeople.length
                ? "Search to add more people"
                : placeholder
          }
          value={query}
          disabled={disabled}
          onFocus={() => {
            if (disabled) return;
            setOpen(true);
            setActiveIndex(-1);
          }}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
            setActiveIndex(-1);
          }}
          onKeyDown={handleKeyDown}
          onBlur={(e) => {
            const next = e.relatedTarget;
            if (!next || !wrapRef.current?.contains(next)) close();
          }}
        />
        {open && !disabled && (
          <div
            className="suggestion-menu coworker-menu"
            id="task-working-with-options"
            role="listbox"
            aria-multiselectable="true"
          >
            {filtered.length === 0 ? (
              <div className="suggestion-state">
                {people.length === 0
                  ? "No other active employees available."
                  : `No people match "${query.trim()}".`}
              </div>
            ) : (
              filtered.map((person, idx) => {
                const selected = selectedSet.has(String(person._id));
                const details = [person.department, person.company].filter(Boolean).join(" · ");
                return (
                  <button
                    type="button"
                    role="option"
                    id={`task-working-with-option-${idx}`}
                    aria-selected={selected}
                    tabIndex={-1}
                    key={person._id}
                    className={`suggestion-item coworker-option ${idx === activeIndex ? "active" : ""} ${
                      selected ? "is-selected" : ""
                    }`}
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => choose(person._id)}
                  >
                    <span className="coworker-option-copy">
                      <span>{person.name}</span>
                      <small>{details || "No department"}</small>
                    </span>
                    {selected && (
                      <span className="coworker-option-check">
                        <Check size={13} /> Selected
                      </span>
                    )}
                  </button>
                );
              })
            )}
          </div>
        )}
      </div>
      {selectedPeople.length > 0 && (
        <div className="coworker-selected" aria-label="Selected people">
          {selectedPeople.map((person) => (
            <span className="coworker-chip" key={person._id}>
              <span className="coworker-chip-copy">
                <b>{person.name}</b>
                {person.department ? <small>{person.department}</small> : null}
              </span>
              <button
                type="button"
                className="coworker-chip-remove"
                aria-label={`Remove ${person.name}`}
                disabled={disabled}
                onClick={() => toggle(person._id)}
              >
                <X size={12} />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function RequestTask({ task }) {
  if (!task) {
    return (
      <div className="request-task">
        <b>Task no longer available</b>
      </div>
    );
  }
  const start = toTimeInput(task.startTime);
  const end = toTimeInput(task.endTime);
  return (
    <div className="request-task">
      <b>{task.title}</b>
      <div className="task-meta">
        <span className="meta-chip">
          <CalendarDays size={12} /> {task.date}
        </span>
        <span className="meta-chip">
          <span className="dot" /> {task.category || "Assignment"}
        </span>
        <span className="meta-chip">
          <Clock3 size={12} /> {task.plannedMinutes} min
        </span>
        {(start || end) && (
          <span className="meta-chip">
            <Clock3 size={12} /> {start || "—"} – {end || "—"}
          </span>
        )}
        {task.project && (
          <span className="meta-chip project">
            <FolderKanban size={12} /> {task.project.projectNumber}
          </span>
        )}
        {task.withPeople && <span className="meta-chip">With {task.withPeople}</span>}
      </div>
    </div>
  );
}

export default function App() {
  const navigate = useNavigate();
  const location = useLocation();
  const [token, setToken] = useState(getToken());
  const [user, setUser] = useState(null);
  const [booting, setBooting] = useState(!!getToken());
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const workspaceRef = useRef(null);
  const userMenuRef = useRef(null);

  const [theme, setTheme] = useState(() => localStorage.getItem("dailyflow_theme") || "light");
  const [navOpen, setNavOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [date, setDate] = useState(initialDate);
  const routeTab = tabFromPathname(location.pathname);
  const tab = routeTab || "plan";
  const [tasks, setTasks] = useState([]);
  const [showTaskModal, setShowTaskModal] = useState(false);
  const [statusUpdating, setStatusUpdating] = useState({});
  const [dragOverStatus, setDragOverStatus] = useState("");
  const [locked, setLocked] = useState(false);
  const [lockInfo, setLockInfo] = useState(null);
  const [projects, setProjects] = useState([]);
  const [users, setUsers] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [companies, setCompanies] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [directoryUsers, setDirectoryUsers] = useState([]);
  const [requestsData, setRequestsData] = useState({ incoming: [], outgoing: [] });
  const [requestBusy, setRequestBusy] = useState(null);
  const [batches, setBatches] = useState([]);
  const [filterUser, setFilterUser] = useState("");
  const [flash, setFlash] = useState(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportType, setReportType] = useState("daily");
  const [reportStart, setReportStart] = useState(date);
  const [reportEnd, setReportEnd] = useState(date);
  const [reportBusy, setReportBusy] = useState(false);

  const [form, setForm] = useState(newTask());
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);
  const [suggestions, setSuggestions] = useState([]);
  const [suggestionsLoading, setSuggestionsLoading] = useState(false);
  const [templates, setTemplates] = useState([]);
  const [templatesLoading, setTemplatesLoading] = useState(false);
  const [templatesVersion, setTemplatesVersion] = useState(0);
  const [templateSaving, setTemplateSaving] = useState(false);
  const [templateBusy, setTemplateBusy] = useState(null);
  const [suggestionOpen, setSuggestionOpen] = useState(false);
  const [suggestionIndex, setSuggestionIndex] = useState(-1);
  const [suggestionsVersion, setSuggestionsVersion] = useState(0);

  const [employee, setEmployee] = useState({ ...blankEmployee });
  const [editEmployee, setEditEmployee] = useState(null);
  const [showEmployeeForm, setShowEmployeeForm] = useState(false);
  const [empSearch, setEmpSearch] = useState("");

  const [projectForm, setProjectForm] = useState({ ...blankProject });
  const [showProjectForm, setShowProjectForm] = useState(false);
  const [editProjectId, setEditProjectId] = useState(null);
  const [projectSearch, setProjectSearch] = useState("");
  const [projectPersonFilter, setProjectPersonFilter] = useState("");

  const [departmentForm, setDepartmentForm] = useState({ ...blankDepartment });
  const [editDepartmentId, setEditDepartmentId] = useState(null);
  const [companyForm, setCompanyForm] = useState({ ...blankCompany });
  const [editCompanyId, setEditCompanyId] = useState(null);

  const [profile, setProfile] = useState(null);
  const [passwordForm, setPasswordForm] = useState({ current: "", next: "", confirm: "" });
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [editingPath, setEditingPath] = useState(null);
  const [pathDraft, setPathDraft] = useState("");
  const [pathBusy, setPathBusy] = useState(null);
  const [copiedKey, setCopiedKey] = useState(null);
  const [directories, setDirectories] = useState([]);
  const [dirSearch, setDirSearch] = useState("");
  const [dirPerson, setDirPerson] = useState("");
  const [dirProject, setDirProject] = useState("");
  const [resetTarget, setResetTarget] = useState(null);
  const [resetPassword, setResetPassword] = useState("");
  const [resetConfirm, setResetConfirm] = useState("");
  const [resetBusy, setResetBusy] = useState(false);

  const [importRows, setImportRows] = useState([]);
  const [importName, setImportName] = useState("");
  const [importResult, setImportResult] = useState(null);
  const [exportFrom, setExportFrom] = useState("");
  const [exportTo, setExportTo] = useState("");
  const [workingBatch, setWorkingBatch] = useState(null);

  const admin = user?.role === "admin";
  const canOversee = ["admin", "ceo"].includes(user?.role);
  const taskOwnerId = admin ? filterUser : user?.id || user?._id || "";
  const suggestionOwnerId = taskOwnerId;
  const selectablePeople = directoryUsers.filter((u) => String(u._id) !== String(taskOwnerId));
  const selectedCoworkers = selectablePeople.filter((u) =>
    (form.withUserIds || []).map(String).includes(String(u._id))
  );
  const selectedDepartment = departments.find((d) => String(d._id) === String(form.withDepartmentId));
  const pendingIncoming = (requestsData.incoming || []).filter((request) => request.status === "Pending");
  const unreadNotifications = notifications.filter((n) => !n.readAt).length;
  const inboxBadge = pendingIncoming.length + unreadNotifications;

  function notify(type, text) {
    setFlash({ type, text });
  }

  function setTab(nextTab) {
    const path = TAB_PATHS[nextTab];
    if (!path) return;
    navigate({ pathname: path, search: date ? `?date=${encodeURIComponent(date)}` : "" });
  }

  async function load() {
    try {
      const me = await api("/auth/me");
      setUser(me.user);
      const qs = new URLSearchParams({ date });
      if (me.user.role === "admin" && filterUser) qs.set("userId", filterUser);

      const requests = [
        api(`/tasks?${qs}`),
        api("/projects"),
        api("/users/directory"),
        api("/requests"),
        api("/notifications"),
        api("/profile"),
        api("/departments"),
        api("/companies")
      ];
      if (me.user.role === "admin") {
        requests.push(api("/users"), api("/data/import/batches"), api("/projects/directories"));
      }
      const [
        plan,
        pr,
        directoryRes,
        requestRes,
        notificationsRes,
        profileRes,
        departmentsRes,
        companiesRes,
        usersRes,
        batchesRes,
        directoriesRes
      ] = await Promise.all(requests);

      setTasks(plan.tasks);
      setLocked(plan.locked);
      setLockInfo(plan.lock || null);
      setProjects(pr.projects);
      setDirectoryUsers(directoryRes.users || []);
      setRequestsData(requestRes || { incoming: [], outgoing: [] });
      setNotifications(notificationsRes?.notifications || []);
      setProfile(profileRes || null);
      setDepartments(departmentsRes?.departments || []);
      setCompanies(companiesRes?.companies || []);
      if (usersRes) setUsers(usersRes.users);
      if (batchesRes) setBatches(batchesRes.batches);
      if (directoriesRes) setDirectories(directoriesRes.directories || []);
    } catch (e) {
      if (e.status === 401) {
        logout();
        notify("error", "Your session expired. Please sign in again.");
        return;
      }
      notify("error", safeError(e));
    } finally {
      setBooting(false);
    }
  }

  useEffect(() => {
    function onUnauthorized() {
      if (!getToken()) return;
      logout();
      notify("error", "Your session expired. Please sign in again.");
    }
    window.addEventListener("dailyflow:unauthorized", onUnauthorized);
    return () => window.removeEventListener("dailyflow:unauthorized", onUnauthorized);
  }, []);

  useEffect(() => {
    if (!userMenuOpen) return;
    function onPointerDown(e) {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target)) {
        setUserMenuOpen(false);
      }
    }
    function onKeyDown(e) {
      if (e.key === "Escape") setUserMenuOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [userMenuOpen]);

  useEffect(() => {
    if (!navOpen) setUserMenuOpen(false);
  }, [navOpen]);

  useEffect(() => {
    if (!showTaskModal) return;
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        setShowTaskModal(false);
        setEditing(null);
        setForm(newTask());
      }
    };
    document.addEventListener("keydown", onKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [showTaskModal]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("dailyflow_theme", theme);
  }, [theme]);

  useEffect(() => {
    if (!navOpen) return;
    const onKeyDown = (e) => {
      if (e.key === "Escape") setNavOpen(false);
    };
    const media = window.matchMedia("(max-width: 1024px)");
    const onMediaChange = (e) => {
      if (!e.matches) setNavOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    media.addEventListener("change", onMediaChange);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      media.removeEventListener("change", onMediaChange);
      document.body.style.overflow = "";
    };
  }, [navOpen]);

  useEffect(() => {
    if (!reportOpen) return;
    const onKeyDown = (e) => {
      if (e.key === "Escape" && !reportBusy) setReportOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [reportOpen, reportBusy]);

  useEffect(() => {
    if (!resetTarget) return;
    const onKeyDown = (e) => {
      if (e.key === "Escape" && !resetBusy) setResetTarget(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [resetTarget, resetBusy]);

  useEffect(() => {
    if (!copiedKey) return;
    const timer = setTimeout(() => setCopiedKey(null), 1800);
    return () => clearTimeout(timer);
  }, [copiedKey]);

  useEffect(() => {
    const url = new URL(window.location.href);
    url.searchParams.set("date", date);
    window.history.replaceState({}, "", url);
  }, [date]);

  useEffect(() => {
    const fromUrl = new URLSearchParams(location.search).get("date");
    if (fromUrl && isValidDateStr(fromUrl) && fromUrl !== date) setDate(fromUrl);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.search]);

  useEffect(() => {
    if (!flash) return;
    const timer = setTimeout(() => setFlash(null), flash.type === "error" ? 6500 : 4000);
    return () => clearTimeout(timer);
  }, [flash]);

  useEffect(() => {
    if (token) {
      setBooting(true);
      load();
    } else {
      setBooting(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, date, filterUser]);

  useEffect(() => {
    setEditing(null);
    setForm(newTask());
    setSuggestionOpen(false);
    setSuggestionIndex(-1);
  }, [date, filterUser]);

  useEffect(() => {
    if (!token) return;
    const refreshInbox = () => {
      Promise.all([api("/requests"), api("/notifications")])
        .then(([requestRes, notificationRes]) => {
          setRequestsData(requestRes || { incoming: [], outgoing: [] });
          setNotifications(notificationRes?.notifications || []);
        })
        .catch(() => {});
    };
    refreshInbox();
    const timer = setInterval(refreshInbox, 60000);
    return () => clearInterval(timer);
  }, [token]);

  useEffect(() => {
    if (!token) {
      setTemplates([]);
      setTemplatesLoading(false);
      return;
    }
    let cancelled = false;
    setTemplatesLoading(true);
    api("/task-templates")
      .then((res) => {
        if (!cancelled) setTemplates(res.templates || []);
      })
      .catch((e) => {
        if (!cancelled) {
          setTemplates([]);
          if (e.status !== 401) notify("error", safeError(e));
        }
      })
      .finally(() => {
        if (!cancelled) setTemplatesLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, templatesVersion]);

  useEffect(() => {
    if (!token || !suggestionOwnerId) {
      setSuggestions([]);
      setSuggestionsLoading(false);
      return;
    }

    const qs = new URLSearchParams({ category: form.category || "Assignment" });
    if (admin) qs.set("userId", suggestionOwnerId);

    let cancelled = false;
    setSuggestions([]);
    setSuggestionIndex(-1);
    setSuggestionsLoading(true);

    api(`/tasks/suggestions?${qs}`)
      .then((res) => {
        if (!cancelled) setSuggestions(res.suggestions || []);
      })
      .catch((e) => {
        if (!cancelled) {
          setSuggestions([]);
          if (e.status !== 401) notify("error", safeError(e));
        }
      })
      .finally(() => {
        if (!cancelled) setSuggestionsLoading(false);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, admin, suggestionOwnerId, form.category, suggestionsVersion]);

  const filteredTemplates = useMemo(() => {
    const q = form.title.trim().toLowerCase();
    const list = q ? templates.filter((t) => t.title.toLowerCase().includes(q)) : templates;
    return list.slice(0, 6);
  }, [templates, form.title]);

  const filteredSuggestions = useMemo(() => {
    const q = form.title.trim().toLowerCase();
    const list = q ? suggestions.filter((s) => s.title.toLowerCase().includes(q)) : suggestions;
    return list.slice(0, 8);
  }, [suggestions, form.title]);

  const suggestionOptions = useMemo(
    () => [
      ...filteredTemplates.map((template) => ({ kind: "template", template })),
      ...filteredSuggestions.map((suggestion) => ({ kind: "history", title: suggestion.title }))
    ],
    [filteredTemplates, filteredSuggestions]
  );

  function applyTemplate(template) {
    const rawProject = template.project?._id || template.project || "";
    const project = projects.some((p) => String(p._id) === String(rawProject)) ? String(rawProject) : "";
    const rawWithUsers =
      Array.isArray(template.withUsers) && template.withUsers.length
        ? template.withUsers
        : template.withUser
          ? [template.withUser]
          : [];
    const withUserIds = [
      ...new Set(
        rawWithUsers
          .map((entry) => String(entry?._id || entry || ""))
          .filter((id) => selectablePeople.some((u) => String(u._id) === id))
      )
    ];
    const startTime = toTimeInput(template.startTime);
    const endTime = toTimeInput(template.endTime);
    const storedMinutes = Number(template.plannedMinutes);
    const minutes =
      durationMinutes(startTime, endTime) ??
      (Number.isInteger(storedMinutes) && storedMinutes >= 1 && storedMinutes <= 1440 ? storedMinutes : 30);
    setForm({
      title: template.title || "",
      category: CATEGORIES.includes(template.category) ? template.category : "Assignment",
      plannedMinutes: minutes,
      startTime,
      endTime,
      withPeople: template.withPeople || "",
      withUserIds,
      withDepartmentId: "",
      project,
      status: STATUSES.includes(template.status) ? template.status : "Planned"
    });
    setSuggestionOpen(false);
    setSuggestionIndex(-1);
  }

  function chooseSuggestionOption(option) {
    if (!option) return;
    if (option.kind === "template") {
      applyTemplate(option.template);
      return;
    }
    setForm((prev) => ({ ...prev, title: option.title }));
    setSuggestionOpen(false);
    setSuggestionIndex(-1);
  }

  function handleTitleKeyDown(e) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSuggestionOpen(true);
      if (suggestionOptions.length) {
        setSuggestionIndex((i) => (i + 1) % suggestionOptions.length);
      }
      return;
    }
    if (e.key === "ArrowUp") {
      if (!suggestionOpen || !suggestionOptions.length) return;
      e.preventDefault();
      setSuggestionIndex((i) => (i <= 0 ? suggestionOptions.length - 1 : i - 1));
      return;
    }
    if (e.key === "Enter" && suggestionOpen && suggestionIndex >= 0 && suggestionOptions[suggestionIndex]) {
      e.preventDefault();
      chooseSuggestionOption(suggestionOptions[suggestionIndex]);
      return;
    }
    if (e.key === "Escape") {
      setSuggestionOpen(false);
      setSuggestionIndex(-1);
    }
  }

  function logout() {
    setAuthToken(null);
    setToken(null);
    setUser(null);
    setNavOpen(false);
    setUserMenuOpen(false);
    setTasks([]);
    setUsers([]);
    setDepartments([]);
    setCompanies([]);
    setDepartmentForm({ ...blankDepartment });
    setEditDepartmentId(null);
    setCompanyForm({ ...blankCompany });
    setEditCompanyId(null);
    setNotifications([]);
    setDirectoryUsers([]);
    setRequestsData({ incoming: [], outgoing: [] });
    setRequestBusy(null);
    setProjects([]);
    setBatches([]);
    setFilterUser("");
    setProfile(null);
    setDirectories([]);
    setPasswordForm({ current: "", next: "", confirm: "" });
    setEditingPath(null);
    setPathDraft("");
    setPathBusy(null);
    setCopiedKey(null);
    setDirSearch("");
    setDirPerson("");
    setDirProject("");
    setResetTarget(null);
    setResetPassword("");
    setResetConfirm("");
    setEditProjectId(null);
    setShowProjectForm(false);
    setProjectSearch("");
    setProjectPersonFilter("");
    navigate("/login", { replace: true });
    setSuggestions([]);
    setSuggestionsLoading(false);
    setTemplates([]);
    setTemplatesLoading(false);
    setTemplateSaving(false);
    setTemplateBusy(null);
    setSuggestionOpen(false);
  }

  async function login(e) {
    e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || cleanEmail.length > 254) {
      notify("error", "Enter a valid email address.");
      return;
    }
    if (!password || password.length > 128) {
      notify("error", "Enter your password.");
      return;
    }
    setBusy(true);
    try {
      const res = await api("/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password })
      });
      setAuthToken(res.token);
      setUser(res.user);
      setToken(res.token);
      setPassword("");
      navigate(postLoginTarget(location.state?.from, res.user.role), { replace: true });
    } catch (e) {
      notify("error", safeError(e));
    } finally {
      setBusy(false);
    }
  }

  async function updateTaskStatus(taskId, nextStatus) {
    const currentTask = tasks.find((task) => String(task._id) === String(taskId));
    if (!currentTask || currentTask.status === nextStatus || statusUpdating[taskId]) return;
    const previousStatus = currentTask.status || "Planned";

    // Update the board immediately; persist the change in the background.
    setTasks((current) => current.map((task) =>
      String(task._id) === String(taskId) ? { ...task, status: nextStatus } : task
    ));
    setStatusUpdating((current) => ({ ...current, [taskId]: true }));

    try {
      await api(`/tasks/${taskId}`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus })
      });
    } catch (error) {
      setTasks((current) => current.map((task) =>
        String(task._id) === String(taskId) ? { ...task, status: previousStatus } : task
      ));
      notify("error", `Couldn't move task. ${safeError(error)}`);
    } finally {
      setStatusUpdating((current) => {
        const next = { ...current };
        delete next[taskId];
        return next;
      });
    }
  }

  function updateTaskTime(field, value) {
    setForm((current) => {
      const next = { ...current, [field]: value };
      const calculated = durationMinutes(next.startTime, next.endTime);
      if (calculated !== null) next.plannedMinutes = calculated;
      return next;
    });
  }

  function scrollToTaskForm() {
    requestAnimationFrame(() => {
      const anchor = workspaceRef.current;
      if (!anchor) return;
      const top = anchor.getBoundingClientRect().top + window.scrollY - 12;
      window.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
    });
  }

  function startEdit(t) {
    const withUserIds = (t.withUsers || [])
      .map((entry) => String(entry?._id || entry || ""))
      .filter((id) => selectablePeople.some((u) => String(u._id) === id));
    setEditing(t._id);
    setShowTaskModal(true);
    setSuggestionOpen(false);
    setSuggestionIndex(-1);
    setForm({
      title: t.title,
      category: t.category || "Assignment",
      plannedMinutes: t.plannedMinutes,
      startTime: toTimeInput(t.startTime),
      endTime: toTimeInput(t.endTime),
      withPeople: t.withPeople || "",
      withUserIds: [...new Set(withUserIds)],
      withDepartmentId: "",
      project: t.project?._id || "",
      status: t.status || "Planned"
    });
  }

  async function saveTask(e) {
    e.preventDefault();
    const departmentTarget = admin && Boolean(form.withDepartmentId);
    const statusOnly = locked && Boolean(editing);
    if (admin && !filterUser && !editing && !departmentTarget) {
      notify("error", "Select an employee or choose a department in Working with.");
      return;
    }
    if (departmentTarget && editing) {
      notify("error", "Department-wide assignment is available when creating a new task. Edit each employee's task individually.");
      return;
    }
    if (locked && !editing) {
      notify("error", "This sheet is locked. Unlock it before adding tasks.");
      return;
    }
    if (!statusOnly) {
      const title = String(form.title || "").trim();
      if (!title) {
        notify("error", "Task detail is required.");
        return;
      }
      if (title.length > 240) {
        notify("error", "Task detail must be 240 characters or less.");
        return;
      }
      if (String(form.withPeople || "").trim().length > 240) {
        notify("error", "Other people / team must be 240 characters or less.");
        return;
      }
      const minutes = Number(durationMinutes(form.startTime, form.endTime) ?? form.plannedMinutes);
      if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) {
        notify("error", "Planned minutes must be a whole number from 1 to 1440.");
        return;
      }
    }
    if (!statusOnly && timeRangeInvalid) {
      notify("error", "End time must be after start time.");
      return;
    }
    setSaving(true);
    try {
      const calculatedMinutes = durationMinutes(form.startTime, form.endTime);
      const body = statusOnly
        ? { status: form.status }
        : {
            ...form,
            plannedMinutes: Number(calculatedMinutes ?? form.plannedMinutes),
            date,
            ...(admin && !departmentTarget && (filterUser || !editing) ? { userId: filterUser } : {}),
            withUserIds: departmentTarget ? [] : [...new Set((form.withUserIds || []).map(String))],
            ...(departmentTarget ? {
              departmentId: form.withDepartmentId,
              departmentName: selectedDepartment?.name
            } : {})
          };
      const response = editing
        ? await api(`/tasks/${editing}`, { method: "PATCH", body: JSON.stringify(body) })
        : await api("/tasks", { method: "POST", body: JSON.stringify(body) });
      let message = response?.departmentWide
        ? `Task assigned to ${response.assignedCount} active employees in ${response.department}.`
        : statusOnly ? "Task status updated." : editing ? "Task updated." : "Task added.";
      if (response?.requestSent) {
        const requested = Array.isArray(response.requestedWith)
          ? response.requestedWith
          : response.requestedWith
            ? [response.requestedWith]
            : [];
        message +=
          requested.length > 1
            ? ` Requests sent to ${requested.length} people.`
            : ` Request sent to ${requested[0]?.name || "the selected person"}.`;
      }
      notify("success", message);
      setForm(newTask());
      setEditing(null);
      setShowTaskModal(false);
      setSuggestionOpen(false);
      setSuggestionIndex(-1);
      setSuggestionsVersion((v) => v + 1);
      await load();
    } catch (e) {
      notify("error", safeError(e));
    } finally {
      setSaving(false);
    }
  }

  async function saveTemplate() {
    const title = form.title.trim();
    if (!title) {
      notify("error", "Enter task detail before saving a template.");
      return;
    }
    if (title.length > 240) {
      notify("error", "Task detail must be 240 characters or less.");
      return;
    }
    if (String(form.withPeople || "").trim().length > 240) {
      notify("error", "Other people / team must be 240 characters or less.");
      return;
    }
    if (timeRangeInvalid) {
      notify("error", "End time must be after start time.");
      return;
    }
    const calculatedMinutes = durationMinutes(form.startTime, form.endTime);
    const minutes = Number(calculatedMinutes ?? form.plannedMinutes);
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) {
      notify("error", "Planned minutes must be a whole number from 1 to 1440.");
      return;
    }
    const withUserIds = form.withDepartmentId ? [] : [...new Set((form.withUserIds || []).map(String))];
    setTemplateSaving(true);
    try {
      const res = await api("/task-templates", {
        method: "POST",
        body: JSON.stringify({
          title,
          category: form.category,
          plannedMinutes: minutes,
          startTime: form.startTime,
          endTime: form.endTime,
          withPeople: form.withPeople,
          withUserIds,
          project: form.project || "",
          status: form.status
        })
      });
      setTemplatesVersion((v) => v + 1);
      notify(
        "success",
        res?.updated
          ? `Template "${title}" updated. It will appear in task detail suggestions.`
          : `Template "${title}" saved. It will appear in task detail suggestions.`
      );
    } catch (e) {
      notify("error", safeError(e));
    } finally {
      setTemplateSaving(false);
    }
  }

  async function removeTemplate(template) {
    if (!confirm(`Delete template "${template.title}"?`)) return;
    setTemplateBusy(template._id);
    try {
      await api(`/task-templates/${template._id}`, { method: "DELETE" });
      setTemplates((current) => current.filter((item) => item._id !== template._id));
      setSuggestionIndex(-1);
      setTemplatesVersion((v) => v + 1);
      notify("success", "Template deleted.");
    } catch (e) {
      notify("error", safeError(e));
    } finally {
      setTemplateBusy(null);
    }
  }

  async function removeTask(id) {
    if (!confirm("Delete this task?")) return;
    try {
      await api(`/tasks/${id}`, { method: "DELETE" });
      notify("success", "Task deleted.");
      if (editing === id) {
        setEditing(null);
        setForm(newTask());
      }
      setSuggestionsVersion((v) => v + 1);
      await load();
    } catch (e) {
      notify("error", safeError(e));
    }
  }

  async function respondRequest(request, action) {
    setRequestBusy(request._id);
    try {
      const res = await api(`/requests/${request._id}/${action}`, { method: "POST" });
      if (action === "accept") {
        const addedDate = res.task?.date || request.task?.date;
        notify("success", `Task added to your sheet${addedDate ? ` for ${addedDate}` : ""}.`);
        setSuggestionsVersion((v) => v + 1);
      } else {
        notify("success", "Request declined.");
      }
      await load();
    } catch (e) {
      notify("error", safeError(e));
    } finally {
      setRequestBusy(null);
    }
  }

  async function lockAction(action) {
    try {
      await api(`/tasks/${action}/${date}`, { method: "POST" });
      notify("success", action === "lock" ? "Sheet locked." : "Sheet unlocked.");
      await load();
    } catch (e) {
      notify("error", safeError(e));
    }
  }

  async function saveEmployee(e) {
    e.preventDefault();
    const name = String(employee.name || "").trim();
    const emailValue = String(employee.email || "").trim().toLowerCase();
    if (!name) {
      notify("error", "Name is required.");
      return;
    }
    if (name.length > 120) {
      notify("error", "Name must be 120 characters or less.");
      return;
    }
    if (emailValue.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailValue)) {
      notify("error", "Enter a valid email address.");
      return;
    }
    if (!["employee", "manager", "admin", "ceo"].includes(employee.role)) {
      notify("error", "Select a valid role.");
      return;
    }
    if (String(employee.department || "").trim().length > 80) {
      notify("error", "Department must be 80 characters or less.");
      return;
    }
    if (!companies.some((c) => c.name === String(employee.company || "").trim())) {
      notify("error", "Select a company.");
      return;
    }
    if ((!editEmployee || employee.password) && (employee.password.length < 8 || employee.password.length > 128)) {
      notify("error", "Password must be 8 to 128 characters.");
      return;
    }
    try {
      if (editEmployee) {
        const body = { ...employee };
        if (!body.password) delete body.password;
        await api(`/users/${editEmployee}`, { method: "PATCH", body: JSON.stringify(body) });
        notify("success", "Account updated.");
      } else {
        await api("/users", { method: "POST", body: JSON.stringify(employee) });
        notify("success", "Account created.");
      }
      setEmployee({ ...blankEmployee });
      setEditEmployee(null);
      setShowEmployeeForm(false);
      await load();
    } catch (e) {
      notify("error", safeError(e));
    }
  }

  async function toggleActive(u) {
    try {
      await api(`/users/${u._id}`, {
        method: "PATCH",
        body: JSON.stringify({ active: !u.active })
      });
      notify("success", u.active ? `${u.name} deactivated.` : `${u.name} activated.`);
      await load();
    } catch (e) {
      notify("error", safeError(e));
    }
  }

  async function saveDepartment(e) {
    e.preventDefault();
    const name = String(departmentForm.name || "").trim();
    const initial = String(departmentForm.initial || "").trim();
    if (!name) {
      notify("error", "Department name is required.");
      return;
    }
    if (name.length > 80) {
      notify("error", "Department name must be 80 characters or less.");
      return;
    }
    if (!/^[A-Za-z0-9]{1,12}$/.test(initial)) {
      notify("error", "Department initial must be 1 to 12 letters or numbers.");
      return;
    }
    try {
      if (editDepartmentId) {
        await api(`/departments/${editDepartmentId}`, {
          method: "PATCH",
          body: JSON.stringify({ name, initial })
        });
        notify("success", `Department ${name} updated.`);
      } else {
        await api("/departments", { method: "POST", body: JSON.stringify({ name, initial }) });
        notify("success", `Department ${name} created.`);
      }
      setDepartmentForm({ ...blankDepartment });
      setEditDepartmentId(null);
      await load();
    } catch (err) {
      notify("error", safeError(err));
    }
  }

  async function saveCompany(e) {
    e.preventDefault();
    const name = String(companyForm.name || "").trim();
    const prefix = String(companyForm.prefix || "").trim();
    if (!name) {
      notify("error", "Company name is required.");
      return;
    }
    if (name.length > 80) {
      notify("error", "Company name must be 80 characters or less.");
      return;
    }
    if (!/^[A-Za-z0-9]{1,20}$/.test(prefix)) {
      notify("error", "Company prefix must be 1 to 20 letters or numbers.");
      return;
    }
    try {
      if (editCompanyId) {
        await api(`/companies/${editCompanyId}`, {
          method: "PATCH",
          body: JSON.stringify({ name, prefix })
        });
        notify("success", `Company ${name} updated.`);
      } else {
        await api("/companies", { method: "POST", body: JSON.stringify({ name, prefix }) });
        notify("success", `Company ${name} created.`);
      }
      setCompanyForm({ ...blankCompany });
      setEditCompanyId(null);
      await load();
    } catch (err) {
      notify("error", safeError(err));
    }
  }

  function projectNumberPreview(ownerUserId) {
    const peopleList = admin ? users : directoryUsers;
    const owner = peopleList.find((u) => String(u._id) === String(ownerUserId));
    if (!owner) return "";
    const company = companies.find((c) => c.name === owner.company);
    const department = departments.find((d) => d.name === owner.department);
    const initial = String(department?.initial || "").trim().toUpperCase();
    if (!company || !initial) return "";
    const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = new RegExp(`^${escapeRegex(company.prefix)}_${escapeRegex(initial)}_(\\d+)$`);
    let maxSequence = 0;
    for (const project of projects) {
      const match = String(project.projectNumber || "").match(pattern);
      if (match) maxSequence = Math.max(maxSequence, Number(match[1]) || 0);
    }
    return `${company.prefix}_${initial}_${String(maxSequence + 1).padStart(3, "0")}`;
  }

  function openNewProject(userId = "") {
    const ownerUserId = userId ? String(userId) : "";
    setProjectForm({ ...blankProject, ownerUserId, people: ownerUserId ? [ownerUserId] : [] });
    setEditProjectId(null);
    setShowProjectForm(true);
    if (tab !== "projects") setTab("projects");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function startEditProject(p) {
    const ownerUserId = String(p.owner?._id || p.owner || p.people?.[0]?._id || p.people?.[0] || "");
    setProjectForm({
      projectNumber: p.projectNumber || "",
      title: p.title || "",
      ownerUserId,
      people: (p.people || []).map((m) => (typeof m === "string" ? m : m._id))
    });
    setEditProjectId(p._id);
    setShowProjectForm(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function closeProjectForm() {
    setProjectForm({ ...blankProject });
    setEditProjectId(null);
    setShowProjectForm(false);
  }

  async function saveProject(e) {
    e.preventDefault();
    const projectTitle = String(projectForm.title || "").trim();
    const ownerUserId = admin
      ? String(projectForm.ownerUserId || "")
      : String(user?.id || user?._id || "");
    if (!projectTitle) {
      notify("error", "Project title is required.");
      return;
    }
    if (projectTitle.length > 160) {
      notify("error", "Project title must be 160 characters or less.");
      return;
    }
    if (!ownerUserId) {
      notify("error", "Select the user this project belongs to.");
      return;
    }
    const people = [...new Set(projectForm.people.map(String))];
    if (!people.includes(ownerUserId)) people.unshift(ownerUserId);
    const payload = { title: projectTitle, ownerUserId, people };
    try {
      if (editProjectId) {
        await api(`/projects/${editProjectId}`, { method: "PATCH", body: JSON.stringify(payload) });
        notify("success", "Project updated.");
      } else {
        await api("/projects", { method: "POST", body: JSON.stringify(payload) });
        notify("success", "Project created.");
      }
      closeProjectForm();
      await load();
    } catch (e) {
      notify("error", safeError(e));
    }
  }

  async function removeProject(p) {
    if (
      !confirm(
        `Delete project "${p.title}" (${p.projectNumber})? Tasks linked to it will stay, but will no longer be linked to a project.`
      )
    ) {
      return;
    }
    try {
      await api(`/projects/${p._id}`, { method: "DELETE" });
      if (editProjectId === p._id) closeProjectForm();
      notify("success", "Project deleted.");
      await load();
    } catch (e) {
      notify("error", safeError(e));
    }
  }

  async function changePassword(e) {
    e.preventDefault();
    if (!passwordForm.current) {
      notify("error", "Enter your current password.");
      return;
    }
    if (passwordForm.next.length < 8 || passwordForm.next.length > 128) {
      notify("error", "New password must be 8 to 128 characters.");
      return;
    }
    if (passwordForm.next === passwordForm.current) {
      notify("error", "New password must be different from your current password.");
      return;
    }
    if (passwordForm.next !== passwordForm.confirm) {
      notify("error", "New password and confirmation do not match.");
      return;
    }
    setPasswordBusy(true);
    try {
      await api("/profile/password", {
        method: "PATCH",
        body: JSON.stringify({
          currentPassword: passwordForm.current,
          newPassword: passwordForm.next
        })
      });
      setPasswordForm({ current: "", next: "", confirm: "" });
      notify("success", "Login password updated.");
    } catch (err) {
      notify("error", safeError(err));
    } finally {
      setPasswordBusy(false);
    }
  }

  function startEditPath(key, current) {
    setEditingPath(key);
    setPathDraft(current || "");
  }

  function cancelEditPath() {
    setEditingPath(null);
    setPathDraft("");
  }

  async function copyPath(key, text) {
    if (!text) return;
    try {
      const copied = await copyToClipboard(text);
      if (!copied) throw new Error("Copy was blocked by the browser.");
      setCopiedKey(key);
      notify("success", "NAS path copied.");
    } catch {
      notify("error", "Could not copy the path automatically. Select the path text and copy it manually.");
    }
  }

  async function savePath(key, saveRequest) {
    const value = pathDraft.trim();
    if (value.length > 1024) {
      notify("error", "NAS path must be 1024 characters or less.");
      return;
    }
    if (/[\u0000-\u001f\u007f]/.test(value)) {
      notify("error", "NAS path must be a single line without control characters.");
      return;
    }
    setPathBusy(key);
    try {
      await saveRequest(value);
      cancelEditPath();
      await load();
      notify("success", value ? "NAS path saved." : "NAS path cleared.");
    } catch (err) {
      notify("error", safeError(err));
    } finally {
      setPathBusy(null);
    }
  }

  async function resetEmployeePassword(e) {
    e.preventDefault();
    if (resetPassword.length < 8 || resetPassword.length > 128) {
      notify("error", "New password must be 8 to 128 characters.");
      return;
    }
    if (resetPassword !== resetConfirm) {
      notify("error", "New password and confirmation do not match.");
      return;
    }
    if (!resetTarget) return;
    setResetBusy(true);
    try {
      await api(`/users/${resetTarget._id}`, {
        method: "PATCH",
        body: JSON.stringify({ password: resetPassword })
      });
      notify("success", `Login password reset for ${resetTarget.name}.`);
      setResetTarget(null);
      setResetPassword("");
      setResetConfirm("");
    } catch (err) {
      notify("error", safeError(err));
    } finally {
      setResetBusy(false);
    }
  }

  function openReportDialog() {
    setReportType("daily");
    setReportStart(date);
    setReportEnd(date);
    setReportOpen(true);
  }

  function chooseReportType(nextType) {
    if (nextType === "custom" && reportType !== "custom") {
      const current = reportRange(reportType, date, reportStart, reportEnd);
      setReportStart(current.start);
      setReportEnd(current.end);
    }
    setReportType(nextType);
  }

  async function generateCeoReport() {
    const selected = reportRange(reportType, date, reportStart, reportEnd);
    const qs = new URLSearchParams();
    let filename;

    if (reportType === "custom") {
      const span = daySpan(reportStart, reportEnd);
      if (!isValidDateStr(reportStart) || !isValidDateStr(reportEnd)) {
        notify("error", "Choose a valid start date and end date.");
        return;
      }
      if (span < 1) {
        notify("error", "Start date must be on or before end date.");
        return;
      }
      if (span > 366) {
        notify("error", "Custom range cannot exceed 366 days.");
        return;
      }
      qs.set("type", "custom");
      qs.set("startDate", reportStart);
      qs.set("endDate", reportEnd);
      filename = `DailyFlow_CEO_Custom_Brief_${reportStart}_to_${reportEnd}.pdf`;
    } else {
      qs.set("type", reportType);
      qs.set("date", date);
      if (reportType === "daily") {
        filename = `DailyFlow_CEO_Executive_Brief_${date}.pdf`;
      } else if (reportType === "weekly") {
        filename = `DailyFlow_CEO_Weekly_Brief_${selected.start}_to_${selected.end}.pdf`;
      } else {
        filename = `DailyFlow_CEO_Monthly_Brief_${selected.start}_to_${selected.end}.pdf`;
      }
    }

    setReportBusy(true);
    try {
      const blob = await api(`/reports/ceo.pdf?${qs}`);
      downloadBlob(blob, filename);
      setReportOpen(false);
      notify("success", "CEO executive brief downloaded.");
    } catch (e) {
      notify("error", safeError(e));
    } finally {
      setReportBusy(false);
    }
  }

  async function exportData() {
    if (exportFrom && !isValidDateStr(exportFrom)) {
      notify("error", "From date must be a valid date.");
      return;
    }
    if (exportTo && !isValidDateStr(exportTo)) {
      notify("error", "To date must be a valid date.");
      return;
    }
    if (exportFrom && exportTo && exportFrom > exportTo) {
      notify("error", "Start date must be on or before end date.");
      return;
    }
    try {
      const q = new URLSearchParams();
      if (exportFrom) q.set("dateFrom", exportFrom);
      if (exportTo) q.set("dateTo", exportTo);
      if (filterUser) q.set("userId", filterUser);
      const blob = await api(`/data/export.csv?${q}`);
      downloadBlob(blob, `DailyFlow_Export_${exportFrom || "all"}_to_${exportTo || "all"}.csv`);
      notify("success", "Export downloaded.");
    } catch (e) {
      notify("error", safeError(e));
    }
  }

  async function chooseImport(e) {
    const file = e.target.files?.[0];
    setImportResult(null);
    if (!file) return;
    if (!/\.csv$/i.test(file.name) && file.type !== "text/csv") {
      notify("error", "Choose a CSV file.");
      e.target.value = "";
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      notify("error", "CSV file must be 5 MB or smaller.");
      e.target.value = "";
      return;
    }
    try {
      const text = await file.text();
      const rows = parseCSV(text);
      if (!rows.length) throw new Error("No task rows found. Please choose a CSV with a header row.");
      if (rows.length > 10000) throw new Error("Import is limited to 10,000 rows per batch.");
      setImportRows(rows);
      setImportName(file.name);
    } catch (err) {
      setImportRows([]);
      setImportName("");
      notify("error", safeError(err));
    }
  }

  async function runImport() {
    if (!importRows.length) return;
    if (
      !confirm(
        `Import ${importRows.length} rows? Existing duplicate tasks will be skipped. You can undo this batch later from Recent imports.`
      )
    )
      return;
    try {
      const result = await api("/data/import", {
        method: "POST",
        body: JSON.stringify({ records: importRows })
      });
      setImportResult(result);
      notify(result.created ? "success" : "info", result.message);
      setImportRows([]);
      setImportName("");
      setSuggestionsVersion((v) => v + 1);
      await load();
    } catch (e) {
      notify("error", safeError(e));
    }
  }

  async function undoBatch(batch) {
    if (!confirm(`Undo this import and remove ${batch.count} imported task(s)?`)) return;
    setWorkingBatch(batch.batchId);
    try {
      const res = await api(`/data/import/batches/${batch.batchId}`, { method: "DELETE" });
      notify("success", res.message);
      setSuggestionsVersion((v) => v + 1);
      await load();
    } catch (e) {
      notify("error", safeError(e));
    } finally {
      setWorkingBatch(null);
    }
  }

  const stats = useMemo(() => {
    const totalMinutes = tasks.reduce((sum, t) => sum + t.plannedMinutes, 0);
    const completed = tasks.filter((t) => t.status === "Completed").length;
    const inProgress = tasks.filter((t) => t.status === "In Progress").length;
    const byCategory = {};
    const byOwner = new Map();
    for (const t of tasks) {
      const cat = t.category || "Other";
      byCategory[cat] = (byCategory[cat] || 0) + t.plannedMinutes;
      if (t.user) {
        const key = t.user._id;
        const entry = byOwner.get(key) || { name: t.user.name, department: t.user.department || "—", count: 0, minutes: 0 };
        entry.count += 1;
        entry.minutes += t.plannedMinutes;
        byOwner.set(key, entry);
      }
    }
    return {
      totalMinutes,
      hours: (totalMinutes / 60).toFixed(1),
      completed,
      inProgress,
      progress: tasks.length ? Math.round((completed / tasks.length) * 100) : 0,
      categories: Object.entries(byCategory).sort((a, b) => b[1] - a[1]),
      owners: [...byOwner.values()].sort((a, b) => b.minutes - a.minutes)
    };
  }, [tasks]);

  const filteredUsers = useMemo(() => {
    const q = empSearch.trim().toLowerCase();
    if (!q) return users;
    return users.filter((u) =>
      [u.name, u.email, u.company, u.department, u.role].some((v) => String(v || "").toLowerCase().includes(q))
    );
  }, [users, empSearch]);

  const filteredProjects = useMemo(() => {
    const tokens = projectSearch
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);
    return projects.filter((p) => {
      if (
        projectPersonFilter &&
        !(p.people || []).some((m) => String(m._id || m) === projectPersonFilter)
      ) {
        return false;
      }
      if (!tokens.length) return true;
      const haystack = [
        p.projectNumber,
        p.title,
        ...(p.people || []).map((m) => `${m.name || ""} ${m.department || ""}`)
      ]
        .join(" ")
        .toLowerCase();
      return tokens.every((token) => haystack.includes(token));
    });
  }, [projects, projectSearch, projectPersonFilter]);

  const directoryPeopleOptions = useMemo(
    () => directories.map((row) => row.user).sort((a, b) => a.name.localeCompare(b.name)),
    [directories]
  );

  const directoryProjectOptions = useMemo(() => {
    const map = new Map();
    for (const row of directories) {
      for (const project of row.projects || []) {
        const id = String(project._id);
        if (!map.has(id)) map.set(id, project);
      }
    }
    return [...map.values()].sort((a, b) => a.projectNumber.localeCompare(b.projectNumber));
  }, [directories]);

  const filteredDirectories = useMemo(() => {
    const tokens = dirSearch
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);
    return directories.filter((row) => {
      if (dirPerson && String(row.user._id) !== dirPerson) return false;
      if (dirProject && !(row.projects || []).some((project) => String(project._id) === dirProject)) {
        return false;
      }
      if (!tokens.length) return true;
      const haystack = [
        row.user.name,
        row.user.email,
        row.user.department,
        row.path,
        ...(row.projects || []).flatMap((project) => [project.projectNumber, project.title])
      ]
        .join(" ")
        .toLowerCase();
      return tokens.every((token) => haystack.includes(token));
    });
  }, [directories, dirSearch, dirPerson, dirProject]);

  const initials = (name) =>
    String(name || "?")
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((x) => x[0].toUpperCase())
      .join("");

  /* ---------------------------------------------------------------- LOGIN */
  if (!token) {
    if (location.pathname !== "/login") {
      return (
        <Navigate
          to="/login"
          replace
          state={{ from: `${location.pathname}${location.search}` }}
        />
      );
    }
    return (
      <div className="auth-page min-h-screen w-full">
        <button
          className="icon-btn theme-toggle auth-theme"
          onClick={() => setTheme(theme === "light" ? "dark" : "light")}
          title="Toggle theme"
          aria-label="Toggle theme"
        >
          {theme === "light" ? <Moon size={18} /> : <Sun size={18} />}
        </button>

        <section
          className="auth-hero"
          onPointerMove={(event) => {
            const bounds = event.currentTarget.getBoundingClientRect();
            const x = ((event.clientX - bounds.left) / bounds.width - 0.5) * 2;
            const y = ((event.clientY - bounds.top) / bounds.height - 0.5) * 2;
            event.currentTarget.style.setProperty("--pointer-x", `${x}`);
            event.currentTarget.style.setProperty("--pointer-y", `${y}`);
          }}
          onPointerLeave={(event) => {
            event.currentTarget.style.setProperty("--pointer-x", "0");
            event.currentTarget.style.setProperty("--pointer-y", "0");
          }}
        >
          <div className="auth-grid" aria-hidden="true" />
          <div className="auth-orb orb-one" />
          <div className="auth-orb orb-two" />
          <div className="auth-hero-inner">
            <div className="brand brand-light">
              <span className="brand-logo"><Sparkles size={20} /></span>
              <div><strong>DailyFlow</strong><small>Work planning, simplified</small></div>
            </div>

            <div className="auth-hero-copy">
              <span className="eyebrow light">A CLEARER WAY TO WORK</span>
              <h1>Make every day<br /><span className="gradient-text">move forward.</span></h1>
              <p>Bring your plans, people and progress into one calm, organised workspace. Know what matters today — and what comes next.</p>
              <div className="auth-proof-row">
                <span><CheckCircle2 size={16} /> Thoughtful daily planning</span>
                <span><ShieldCheck size={16} /> Secure team workspace</span>
              </div>
            </div>

            <div className="auth-preview" aria-label="DailyFlow planning preview">
              <div className="preview-topline">
                <div><span className="preview-dot" /><span className="preview-dot" /><span className="preview-dot" /></div>
                <span>MY WORKSPACE <span className="preview-live">LIVE</span></span>
              </div>
              <div className="preview-heading"><div><small>THURSDAY · TODAY</small><strong>Your day, in focus.</strong></div><span className="preview-date">31 <small>DEC</small></span></div>
              <div className="preview-task"><span className="task-check"><Check size={13} /></span><div><b>Review project priorities</b><small>Planning · 09:00 – 09:30</small></div><span className="task-status">Done</span></div>
              <div className="preview-task"><span className="task-check pending"><Clock3 size={13} /></span><div><b>Build the next milestone</b><small>Development · 10:00 – 12:00</small></div><span className="task-status active">In progress</span></div>
              <div className="preview-task"><span className="task-check muted-check"><CalendarDays size={13} /></span><div><b>Team progress check-in</b><small>Team · 14:30 – 15:00</small></div><span className="task-status upcoming">Upcoming</span></div>
              <div className="preview-progress"><div><span>Daily progress</span><b>68%</b></div><span className="progress-track"><i /></span></div>
            </div>
            <div className="auth-hero-footer"><span>PLAN WITH CLARITY.</span><span>DO GREAT WORK.</span><span>REPEAT.</span></div>
          </div>
        </section>

        <section className="auth-panel">
          <div className="auth-panel-inner">
            <div className="auth-mobile-brand">
              <span className="brand-logo"><Sparkles size={19} /></span><strong>DailyFlow</strong>
            </div>
            <form className="auth-card" onSubmit={login}>
              <div className="auth-card-head">
                <span className="eyebrow">YOUR WORKSPACE AWAITS</span>
                <h2>Welcome back</h2>
                <p>Sign in with your work account to pick up where you left off.</p>
              </div>

              {flash && (
                <div className={`alert ${flash.type}`}>
                  <AlertTriangle size={16} /><span>{flash.text}</span>
                </div>
              )}

              <label className="field">
                <span>Work email</span>
                <div className="input-wrap">
                  <Mail size={16} />
                  <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@company.com" autoComplete="username" required />
                </div>
              </label>

              <label className="field">
                <span>Password</span>
                <div className="input-wrap">
                  <KeyRound size={16} />
                  <input
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    autoComplete="current-password"
                    required
                  />
                  <button type="button" className="peek" onClick={() => setShowPassword((v) => !v)} aria-label={showPassword ? "Hide password" : "Show password"}>
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </label>

              <button className="btn btn-primary full auth-submit" disabled={busy}>
                {busy ? <span className="css-loader" aria-hidden="true" /> : <ArrowUpRight size={17} />}
                {busy ? "Signing you in…" : "Sign in to DailyFlow"}
              </button>
              <p className="auth-foot">Need an account? Ask your DailyFlow administrator.</p>
            </form>
            <div className="auth-security"><ShieldCheck size={15} /> Your workspace is protected and private.</div>
          </div>
        </section>
      </div>
    );
  }

  /* ------------------------------------------------------------- DASHBOARD */
  if (booting && !user) {
    return (
      <div className="splash">
        <span className="brand-logo pulse">
          <Sparkles size={22} />
        </span>
        <p>Loading your workspace…</p>
      </div>
    );
  }

  if (user) {
    const currentTab = tabFromPathname(location.pathname);
    if (location.pathname === "/login") {
      return <Navigate to={postLoginTarget(location.state?.from, user.role)} replace />;
    }
    if (
      location.pathname === "/" ||
      !currentTab ||
      !canAccessTab(user.role, currentTab)
    ) {
      return <Navigate to="/plan" replace />;
    }
  }

  const navButton = (id, label, Icon, badge) => (
    <button
      className={tab === id ? "nav-item active" : "nav-item"}
      aria-current={tab === id ? "page" : undefined}
      onClick={() => {
        setTab(id);
        setNavOpen(false);
        setUserMenuOpen(false);
      }}
    >
      <Icon size={18} />
      <span>{label}</span>
      {badge ? <em>{badge}</em> : null}
    </button>
  );

  const meta = TAB_META[tab] || TAB_META.plan;
  const lockReason = lockInfo?.reason;
  const autoPlannedMinutes = durationMinutes(form.startTime, form.endTime);
  const timeRangeInvalid = Boolean(form.startTime && form.endTime && autoPlannedMinutes === null);
  const dateIsToday = date === today();
  const activeReportRange = reportRange(reportType, date, reportStart, reportEnd);
  const customReportDays = reportType === "custom" ? daySpan(reportStart, reportEnd) : 0;
  const reportCustomError =
    reportType !== "custom"
      ? ""
      : !reportStart || !reportEnd
        ? "Choose both a start date and an end date."
        : customReportDays < 1
          ? "Start date must be on or before end date."
          : customReportDays > 366
            ? "Custom range cannot exceed 366 days."
            : "";
  const reportRangeSummary =
    reportType === "custom"
      ? reportCustomError
        ? ""
        : `${reportStart} to ${reportEnd} · ${customReportDays} day${customReportDays === 1 ? "" : "s"}`
      : `${activeReportRange.start} to ${activeReportRange.end} · ${
          reportType === "daily" ? 1 : reportType === "weekly" ? 7 : 30
        } day${reportType === "daily" ? "" : "s"}`;
  const topbarSubtitle =
    tab === "inbox"
      ? "Work requests, notifications and sent requests in one place"
      : tab === "profile"
        ? "Account details, password and personal NAS directory"
        : tab === "directories"
          ? "One NAS directory per person, searchable by person and project"
          : formatLongDate(date);
  const topbarEyebrow =
    tab === "inbox"
      ? "INBOX"
      : tab === "profile"
        ? "ACCOUNT"
        : tab === "directories"
          ? "ADMINISTRATION"
          : dateIsToday
            ? "TODAY"
            : "SELECTED DATE";
  const activeDirectoryFilters = Boolean(dirSearch.trim() || dirPerson || dirProject);
  const profileUser = profile?.user || user;
  const profileDirectory = profile?.directory || { path: "", updatedAt: null };
  const profileProjects = profile?.projects || [];

  function renderPathControl(key, path, saveRequest) {
    const busy = pathBusy === key;
    if (editingPath === key) {
      return (
        <div className="path-editor">
          <input
            value={pathDraft}
            onChange={(e) => setPathDraft(e.target.value)}
            placeholder="\\\\nas\\share\\projects\\PRJ-001\\folder"
            aria-label="NAS directory path"
            autoFocus
            disabled={busy}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                savePath(key, saveRequest);
              } else if (e.key === "Escape") {
                cancelEditPath();
              }
            }}
          />
          <div className="path-actions">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => savePath(key, saveRequest)}
              disabled={busy}
            >
              {busy ? <Loader2 size={14} className="spin" /> : <Check size={14} />}
              Save path
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={cancelEditPath} disabled={busy}>
              Cancel
            </button>
          </div>
        </div>
      );
    }

    const copied = copiedKey === key;
    return (
      <div className="path-display">
        {path ? (
          <code className="path-text">{path}</code>
        ) : (
          <span className="path-empty">No NAS path saved yet.</span>
        )}
        <div className="path-actions">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => copyPath(key, path)}
            disabled={!path}
            title={path ? "Copy NAS path" : "No path to copy"}
          >
            {copied ? <Check size={14} /> : <Copy size={14} />}
            {copied ? "Copied" : "Copy"}
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => startEditPath(key, path)}
          >
            <Edit3 size={14} /> Edit path
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="app-shell">
      {navOpen && (
        <button
          type="button"
          className="nav-backdrop"
          aria-label="Close navigation menu"
          onClick={() => setNavOpen(false)}
        />
      )}

      <aside id="main-sidebar" className={navOpen ? "sidebar open" : "sidebar"}>
        <div className="sidebar-head">
          <div className="brand brand-light">
            <span className="brand-logo">
              <Sparkles size={19} />
            </span>
            <div>
              <strong>DailyFlow</strong>
              <small>Work planning</small>
            </div>
          </div>
          <button
            type="button"
            className="icon-btn ghost-light sidebar-close"
            aria-label="Close navigation menu"
            onClick={() => setNavOpen(false)}
          >
            <X size={18} />
          </button>
        </div>

        <div className="sidebar-context">
          <span className="sidebar-context-mark"><span /></span>
          <div><b>Workspace</b><small>DailyFlow team hub</small></div>
          <ChevronRight size={15} />
        </div>

        <nav className="side-nav" aria-label="Main navigation">
          <p className="nav-label">Workspace</p>
          {navButton("plan", "Daily plan", ClipboardList)}
          {navButton("workflow", "Task workflow", Layers)}
          {navButton("inbox", "Inbox", Bell, inboxBadge || null)}
          {navButton("projects", "Projects", FolderKanban)}
          {canOversee && navButton("overview", "Management overview", BarChart3)}
          {admin && (
            <>
              <p className="nav-label">Administration</p>
              {navButton("sheet", "Sheet dashboard", Layers)}
              {navButton("employees", "Employees", Users)}
              {navButton("directories", "Project directories", HardDrive)}
            </>
          )}
        </nav>

        {user?.role === "ceo" && (
          <button className="ceo-cta" onClick={openReportDialog}>
            <span>
              <FileText size={17} />
              <b>CEO PDF brief</b>
              <small>Daily · Weekly · Monthly · Custom</small>
            </span>
            <ArrowUpRight size={16} />
          </button>
        )}

        <div className="sidebar-status">
          <span className="sidebar-status-dot" />
          <span><b>Workspace active</b><small>Your team space is ready</small></span>
        </div>

        <div className="sidebar-foot" ref={userMenuRef}>
          {userMenuOpen && (
            <div className="user-menu-popover" role="menu" aria-label="Account menu">
              <button
                type="button"
                role="menuitem"
                className="user-menu-item"
                onClick={() => {
                  setTab("profile");
                  setNavOpen(false);
                  setUserMenuOpen(false);
                }}
              >
                <UserRound size={16} />
                <span>My profile</span>
              </button>
              <div className="user-menu-divider" />
              <button type="button" role="menuitem" className="user-menu-item danger" onClick={logout}>
                <LogOut size={16} />
                <span>Log out</span>
              </button>
            </div>
          )}
          <button
            type="button"
            className={`user-menu-trigger ${userMenuOpen ? "open" : ""}`}
            aria-haspopup="menu"
            aria-expanded={userMenuOpen}
            aria-label={`Account menu for ${user?.name || "user"}`}
            onClick={() => setUserMenuOpen((open) => !open)}
          >
            <div className="avatar">{initials(user?.name)}</div>
            <div className="user-meta">
              <b>{user?.name}</b>
              <small>
                {user?.role} · {user?.department || "Company"}
              </small>
            </div>
            <MoreHorizontal size={17} className="user-menu-more" />
          </button>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="icon-btn nav-toggle"
              aria-label={navOpen ? "Close navigation menu" : "Open navigation menu"}
              aria-expanded={navOpen}
              aria-controls="main-sidebar"
              onClick={() => setNavOpen((open) => !open)}
            >
              {navOpen ? <X size={19} /> : <Menu size={19} />}
            </button>
            <div className="topbar-title">
              <span className="eyebrow">{topbarEyebrow}</span>
              <h1>{meta.title}</h1>
              <p>{topbarSubtitle}</p>
            </div>
          </div>

          <div className="topbar-actions">
            <div className="date-nav">
              <button className="icon-btn" onClick={() => setDate(newDate(date, -1))} title="Previous day">
                <ChevronLeft size={18} />
              </button>
              <label className="date-input">
                <CalendarDays size={16} />
                <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
              </label>
              <button className="icon-btn" onClick={() => setDate(newDate(date, 1))} title="Next day">
                <ChevronRight size={18} />
              </button>
              <button className="btn btn-ghost btn-sm" onClick={() => setDate(today())} disabled={dateIsToday}>
                Today
              </button>
            </div>
            <button className="icon-btn" onClick={load} title="Refresh data">
              <RefreshCw size={17} />
            </button>
            <button
              className="icon-btn"
              onClick={() => setTheme(theme === "light" ? "dark" : "light")}
              title="Toggle theme"
            >
              {theme === "light" ? <Moon size={17} /> : <Sun size={17} />}
            </button>
          </div>
        </header>

        {flash && (
          <div className={`toast ${flash.type}`} role="status">
            {flash.type === "error" ? <AlertTriangle size={17} /> : <CheckCircle2 size={17} />}
            <span>{flash.text}</span>
            <button onClick={() => setFlash(null)} aria-label="Dismiss">
              <X size={15} />
            </button>
          </div>
        )}

        {(tab === "plan" || tab === "sheet") && (
          <>
            <section className="hero-strip">
              <div>
                <span className="eyebrow light">{tab === "sheet" ? "SHEET CONTROL" : "DAILY WORKSPACE"}</span>
                <h2>{formatLongDate(date)}</h2>
                <p>
                  {tab === "sheet"
                    ? "Review, correct and lock planning sheets for any employee."
                    : "Capture the work you intend to focus on and track its status."}
                </p>
              </div>
              <div className={`lock-chip ${locked ? "locked" : "open"}`} title={lockReason || ""}>
                {locked ? <LockKeyhole size={16} /> : <Unlock size={16} />}
                <div>
                  <b>{locked ? "Sheet locked" : "Open for editing"}</b>
                  <small>
                    {locked
                      ? lockReason
                        ? `${lockReason} · Only task status can be changed`
                        : "Only task status can be changed"
                      : "Changes are allowed"}
                  </small>
                </div>
              </div>
            </section>

            {pendingIncoming.length > 0 && (
              <section className="card request-banner">
                <div className="request-banner-icon">
                  <Bell size={19} />
                </div>
                <div className="request-banner-copy">
                  <b>
                    {pendingIncoming.length} work request{pendingIncoming.length === 1 ? "" : "s"} waiting for your
                    response
                  </b>
                  <p>Accept a request to add its task to your sheet automatically.</p>
                </div>
                <button className="btn btn-primary btn-sm" onClick={() => setTab("inbox")}>
                  Review requests <ArrowUpRight size={15} />
                </button>
              </section>
            )}

            {admin && tab === "sheet" && !filterUser ? (
              <section className="sheet-folders-page">
                <div className="sheet-folders-heading">
                  <div>
                    <span className="eyebrow">EMPLOYEE WORKSPACE</span>
                    <h2>Planning sheets</h2>
                    <p>Select an employee folder to open and review their daily planning sheet.</p>
                  </div>
                  <div className="sheet-folder-total"><Users size={16} /> {users.length} employees</div>
                </div>
                {users.length === 0 ? (
                  <div className="card empty-state">
                    <span className="empty-icon"><FolderKanban size={25} /></span>
                    <b>No employee folders yet</b>
                    <p>Create an employee account to see their planning sheet here.</p>
                  </div>
                ) : (
                  <div className="sheet-folder-grid">
                    {users.map((person, index) => (
                      <button
                        type="button"
                        className="sheet-folder-card"
                        key={person._id}
                        style={{ "--folder-delay": `${Math.min(index, 12) * 35}ms` }}
                        onClick={() => setFilterUser(person._id)}
                      >
                        <span className="sheet-folder-art"><FolderKanban size={25} /></span>
                        <span className="sheet-folder-info">
                          <b>{person.name}</b>
                          <small>{person.department || person.role || "Employee"}</small>
                          <em>{person.email || "Open planning sheet"}</em>
                        </span>
                        <span className="sheet-folder-open"><ChevronRight size={17} /></span>
                      </button>
                    ))}
                  </div>
                )}
              </section>
            ) : (
              <>
            {admin && (
              <section className="card control-card">
                {tab === "sheet" && filterUser && (
                  <button type="button" className="btn btn-ghost" onClick={() => setFilterUser("")}>
                    <ChevronLeft size={15} /> All employee folders
                  </button>
                )}
                <div className="control-left">
                  <label className="field compact">
                    <span>Employee sheet</span>
                    <select value={filterUser} onChange={(e) => setFilterUser(e.target.value)}>
                      <option value="">All employees</option>
                      {users.map((u) => (
                        <option key={u._id} value={u._id}>
                          {u.name} · {u.department || "No department"}
                        </option>
                      ))}
                    </select>
                  </label>
                  {!filterUser && (
                    <p className="hint">
                      <AlertTriangle size={14} /> Select one employee to add or edit their tasks.
                    </p>
                  )}
                </div>
                <div className="button-row">
                  <button className="btn btn-ghost" onClick={() => lockAction("unlock")}>
                    <Unlock size={15} /> Unlock date
                  </button>
                  <button className="btn btn-warn" onClick={() => lockAction("lock")}>
                    <LockKeyhole size={15} /> Lock date
                  </button>
                </div>
              </section>
            )}

            {admin && tab === "sheet" && (
              <section className="card data-tools">
                <div className="section-head">
                  <div>
                    <h3>
                      <Download size={18} /> Historical data · Import &amp; export
                    </h3>
                    <p>Move planning records in and out of DailyFlow using CSV files.</p>
                  </div>
                </div>

                <div className="data-grid">
                  <div className="sub-card">
                    <h4>
                      <Upload size={16} /> Import historical tasks
                    </h4>
                    <p className="muted">
                      Required columns: <code>date</code>, <code>employeeName</code> or <code>employeeEmail</code>,{" "}
                      <code>title</code>, <code>plannedMinutes</code>. Optional: department, category, startTime,
                      endTime, withPeople, status, projectNumber, projectTitle.
                    </p>
                    <label className="file-picker">
                      <Upload size={15} />
                      <span>{importName || "Choose CSV file"}</span>
                      <input type="file" accept=".csv,text/csv" onChange={chooseImport} />
                    </label>
                    {importName && (
                      <p className="file-note">
                        {importName} · {importRows.length} row(s) ready
                      </p>
                    )}
                    {importRows.length > 0 && (
                      <>
                        <div className="preview-note">
                          <b>Preview:</b>{" "}
                          {importRows
                            .slice(0, 3)
                            .map(
                              (x) =>
                                `${x.employeeName || x.employeeEmail || "Unknown"} — ${x.date} — ${
                                  x.title || x.task || "Untitled"
                                }`
                            )
                            .join("  |  ")}
                          {importRows.length > 3 ? `  ·  +${importRows.length - 3} more` : ""}
                        </div>
                        <button className="btn btn-primary" onClick={runImport}>
                          <Upload size={15} /> Import {importRows.length} rows
                        </button>
                      </>
                    )}
                    {importResult && (
                      <div className="import-result">
                        <b>{importResult.message}</b>
                        <small>
                          Created: {importResult.created} · Duplicates: {importResult.duplicates} · Invalid:{" "}
                          {importResult.invalid}
                        </small>
                        {importResult.issues?.length > 0 && (
                          <details>
                            <summary>View {importResult.issues.length} import issue(s)</summary>
                            {importResult.issues.slice(0, 20).map((x, idx) => (
                              <p key={idx}>
                                Row {x.row}: {x.message}
                              </p>
                            ))}
                          </details>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="sub-card">
                    <h4>
                      <Download size={16} /> Export planning records
                    </h4>
                    <p className="muted">
                      Export all employees or the selected one. Leave dates blank to export the full history.
                    </p>
                    <div className="two-fields">
                      <label className="field compact">
                        <span>From date</span>
                        <input type="date" value={exportFrom} onChange={(e) => setExportFrom(e.target.value)} />
                      </label>
                      <label className="field compact">
                        <span>To date</span>
                        <input type="date" value={exportTo} onChange={(e) => setExportTo(e.target.value)} />
                      </label>
                    </div>
                    <button className="btn btn-secondary" onClick={exportData}>
                      <Download size={15} /> Export CSV
                    </button>

                    {batches.length > 0 && (
                      <div className="batch-list">
                        <p className="batch-title">Recent imports</p>
                        {batches.slice(0, 5).map((b) => (
                          <div className="batch-row" key={b.batchId}>
                            <div>
                              <b>{b.count} task(s)</b>
                              <small>
                                {b.dateFrom === b.dateTo ? b.dateFrom : `${b.dateFrom} → ${b.dateTo}`} ·{" "}
                                {new Date(b.createdAt).toLocaleString()}
                              </small>
                            </div>
                            <button
                              className="btn btn-ghost btn-sm danger-text"
                              onClick={() => undoBatch(b)}
                              disabled={workingBatch === b.batchId}
                            >
                              {workingBatch === b.batchId ? (
                                <Loader2 size={14} className="spin" />
                              ) : (
                                <Undo2 size={14} />
                              )}
                              Undo
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </section>
            )}

            <section className="stat-grid">
              <div className="stat-card">
                <span className="stat-icon indigo">
                  <ListChecks size={19} />
                </span>
                <div>
                  <small>Tasks</small>
                  <strong>{tasks.length}</strong>
                  <em>{stats.inProgress} in progress</em>
                </div>
              </div>
              <div className="stat-card">
                <span className="stat-icon cyan">
                  <Timer size={19} />
                </span>
                <div>
                  <small>Planned time</small>
                  <strong>{stats.hours}h</strong>
                  <em>{stats.totalMinutes} minutes</em>
                </div>
              </div>
              <div className="stat-card">
                <span className="stat-icon emerald">
                  <CheckCircle2 size={19} />
                </span>
                <div>
                  <small>Completed</small>
                  <strong>{stats.completed}</strong>
                  <em>{stats.progress}% of tasks</em>
                </div>
              </div>
              <div className="stat-card">
                <span className="stat-icon amber">
                  <Users size={19} />
                </span>
                <div>
                  <small>{admin && !filterUser ? "People with tasks" : "Owner"}</small>
                  <strong>{admin && !filterUser ? stats.owners.length : user?.name?.split(" ")[0] || "—"}</strong>
                  <em>{filterUser ? users.find((u) => u._id === filterUser)?.name || "Selected employee" : date}</em>
                </div>
              </div>
            </section>

            <div className="workspace-grid" ref={workspaceRef}>
              <div className="add-task-launcher">
                <button
                  type="button"
                  className="btn btn-primary add-task-open"
                  onClick={() => {
                    setEditing(null);
                    setForm(newTask());
                    setShowTaskModal(true);
                  }}
                  disabled={locked && !editing}
                >
                  <Plus size={16} /> Add task
                </button>
              </div>

              {showTaskModal && (<div
                className="task-modal-backdrop"
                role="presentation"
                onMouseDown={(event) => {
                  if (event.target === event.currentTarget) {
                    setShowTaskModal(false);
                    setEditing(null);
                    setForm(newTask());
                  }
                }}
              >
                <section className="card form-card task-modal" role="dialog" aria-modal="true" aria-labelledby="task-modal-title">
                <div className="section-head tight">
                  <div>
                    <h3 id="task-modal-title">
                      {editing ? <Edit3 size={18} /> : <Plus size={18} />}
                      {editing ? "Edit task" : "Create a task"}
                    </h3>
                    <p>
                      {admin
                        ? filterUser
                          ? `Entering data for ${users.find((u) => u._id === filterUser)?.name || "selected employee"}.`
                          : "Select an employee sheet to see their past tasks; saved templates are still available."
                        : "Start typing to reuse a saved template or a past task."}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="icon-btn task-modal-close"
                    aria-label="Close add task form"
                    onClick={() => {
                      setShowTaskModal(false);
                      setEditing(null);
                      setForm(newTask());
                    }}
                  >
                    <X size={17} />
                  </button>
                </div>

                {locked && !editing && (
                  <div className="form-banner lock-banner">
                    <b>
                      <LockKeyhole size={15} /> Sheet locked
                    </b>
                    <span>New tasks are disabled. Use Edit on an existing task to change only its status.</span>
                  </div>
                )}

                {editing && (
                  <div className="edit-banner">
                    {locked ? <LockKeyhole size={14} /> : <Edit3 size={14} />}
                    {locked ? "Sheet locked — only task status can be changed" : "Editing an existing task"}
                    <button
                      type="button"
                      onClick={() => {
                        setEditing(null);
                        setForm(newTask());
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                )}

                <form
                  className={`task-form ${locked ? "is-locked" : ""} ${
                    locked && editing ? "is-status-only" : ""
                  }`}
                  onSubmit={saveTask}
                >
                  <div className="field span-2 task-detail-field">
                    <span>
                      Task detail <i>saved templates &amp; past tasks</i>
                    </span>
                    <div className="suggestion-wrap">
                      <input
                        id="task-detail"
                        autoComplete="off"
                        role="combobox"
                        aria-autocomplete="list"
                        aria-expanded={suggestionOpen}
                        aria-controls="task-detail-suggestions"
                        aria-activedescendant={
                          suggestionIndex >= 0 && suggestionOptions[suggestionIndex]
                            ? `task-detail-option-${suggestionIndex}`
                            : undefined
                        }
                        placeholder="What are you working on?"
                        value={form.title}
                        disabled={locked}
                        onFocus={() => setSuggestionOpen(true)}
                        onChange={(e) => {
                          setForm({ ...form, title: e.target.value });
                          setSuggestionOpen(true);
                          setSuggestionIndex(-1);
                        }}
                        onKeyDown={handleTitleKeyDown}
                        onBlur={() => setSuggestionOpen(false)}
                        required
                      />
                      {(suggestionsLoading || templatesLoading) && (
                        <Loader2 size={15} className="spin suggestion-spinner" aria-hidden="true" />
                      )}
                      {suggestionOpen && (
                        <div className="suggestion-menu" id="task-detail-suggestions" role="listbox">
                          {(suggestionsLoading || templatesLoading) && suggestionOptions.length === 0 && (
                            <div className="suggestion-state">
                              <Loader2 size={14} className="spin" /> Loading templates and past task details…
                            </div>
                          )}
                          {!suggestionsLoading && !templatesLoading && suggestionOptions.length === 0 && (
                            <div className="suggestion-state">
                              {suggestionOwnerId
                                ? `No saved templates or past ${form.category} tasks${
                                    admin ? " for this employee" : ""
                                  } yet. Save this task as a template to reuse it next time.`
                                : "No saved templates yet. Select one employee in the Employee sheet filter to see their past tasks."}
                            </div>
                          )}
                          {filteredTemplates.length > 0 && (
                            <>
                              <div className="suggestion-group-label" aria-hidden="true">
                                Saved templates
                              </div>
                              {filteredTemplates.map((template, idx) => (
                                <div
                                  key={template._id}
                                  className={`suggestion-row ${idx === suggestionIndex ? "active" : ""}`}
                                  onMouseEnter={() => setSuggestionIndex(idx)}
                                >
                                  <button
                                    type="button"
                                    role="option"
                                    id={`task-detail-option-${idx}`}
                                    aria-selected={idx === suggestionIndex}
                                    className="suggestion-item suggestion-template-main"
                                    onMouseDown={(e) => e.preventDefault()}
                                    onClick={() => chooseSuggestionOption(suggestionOptions[idx])}
                                  >
                                    <span>{template.title}</span>
                                    <small>
                                      Template · {template.category} · {template.plannedMinutes} min
                                    </small>
                                  </button>
                                  <button
                                    type="button"
                                    className="suggestion-delete"
                                    aria-label={`Delete template ${template.title}`}
                                    title="Delete template"
                                    disabled={templateBusy === template._id}
                                    onMouseDown={(e) => e.preventDefault()}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      removeTemplate(template);
                                    }}
                                  >
                                    {templateBusy === template._id ? (
                                      <Loader2 size={13} className="spin" />
                                    ) : (
                                      <Trash2 size={13} />
                                    )}
                                  </button>
                                </div>
                              ))}
                            </>
                          )}
                          {filteredSuggestions.length > 0 && (
                            <>
                              <div className="suggestion-group-label" aria-hidden="true">
                                Past {form.category} tasks
                              </div>
                              {filteredSuggestions.map((s, idx) => {
                                const optionIndex = filteredTemplates.length + idx;
                                return (
                                  <button
                                    type="button"
                                    role="option"
                                    id={`task-detail-option-${optionIndex}`}
                                    aria-selected={optionIndex === suggestionIndex}
                                    key={s.title.toLowerCase()}
                                    className={`suggestion-item ${
                                      optionIndex === suggestionIndex ? "active" : ""
                                    }`}
                                    onMouseDown={(e) => e.preventDefault()}
                                    onMouseEnter={() => setSuggestionIndex(optionIndex)}
                                    onClick={() => chooseSuggestionOption(suggestionOptions[optionIndex])}
                                  >
                                    <span>{s.title}</span>
                                    <small>
                                      Used {s.count}×{s.lastUsed ? ` · last ${s.lastUsed}` : ""}
                                    </small>
                                  </button>
                                );
                              })}
                            </>
                          )}
                        </div>
                      )}
                    </div>
                    <p className="suggestion-hint">
                      {suggestionOwnerId ? (
                        <>
                          Saved templates appear first, followed by{" "}
                          {admin ? "the selected employee's" : "your"} past <b>{form.category}</b> tasks. Use{" "}
                          <b>Save as template</b> below to reuse all task details next time.
                        </>
                      ) : (
                        <>
                          Your saved templates appear here. Select one employee in the Employee sheet filter to
                          see their past task suggestions.
                        </>
                      )}
                    </p>
                  </div>

                  <label className="field">
                    <span>Category</span>
                    <select
                      value={form.category}
                      disabled={locked}
                      onChange={(e) => {
                        setForm({ ...form, category: e.target.value });
                        setSuggestions([]);
                        setSuggestionOpen(false);
                        setSuggestionIndex(-1);
                      }}
                    >
                      {CATEGORIES.map((x) => (
                        <option key={x}>{x}</option>
                      ))}
                    </select>
                  </label>

                  <label className="field">
                    <span>
                      Planned minutes {autoPlannedMinutes !== null && <i>auto</i>}
                    </span>
                    <input
                      type="number"
                      min="1"
                      max="1440"
                      value={autoPlannedMinutes ?? form.plannedMinutes}
                      disabled={locked}
                      readOnly={autoPlannedMinutes !== null}
                      className={autoPlannedMinutes !== null ? "auto-calc" : ""}
                      onChange={(e) => setForm({ ...form, plannedMinutes: e.target.value })}
                      required
                    />
                    {autoPlannedMinutes !== null && (
                      <small className="calc-hint">
                        Calculated from {form.startTime} to {form.endTime}.
                      </small>
                    )}
                    {timeRangeInvalid && (
                      <small className="calc-hint error">End time must be after start time.</small>
                    )}
                  </label>

                  <label className="field status-field">
                    <span>Status</span>
                    <select
                      value={form.status}
                      disabled={locked && !editing}
                      onChange={(e) => setForm({ ...form, status: e.target.value })}
                    >
                      {STATUSES.map((x) => (
                        <option key={x}>{x}</option>
                      ))}
                    </select>
                  </label>

                  <div className="field">
                    <span>
                      Project <i>Type to search</i>
                    </span>
                    <ProjectPicker
                      value={form.project}
                      projects={projects}
                      disabled={locked}
                      onChange={(project) => setForm({ ...form, project })}
                    />
                  </div>

                  <label className="field">
                    <span>
                      Start time <i>optional</i>
                    </span>
                    <input
                      type="time"
                      value={form.startTime}
                      disabled={locked}
                      onChange={(e) => updateTaskTime("startTime", e.target.value)}
                    />
                  </label>

                  <label className="field">
                    <span>
                      End time <i>optional</i>
                    </span>
                    <input
                      type="time"
                      value={form.endTime}
                      disabled={locked}
                      onChange={(e) => updateTaskTime("endTime", e.target.value)}
                    />
                  </label>

                  <div className="field span-2">
                    <span>
                      Working with <i>optional — search and select one or more people; requests are sent</i>
                    </span>
                    <CoworkerPicker
                      selectedIds={form.withUserIds}
                      people={selectablePeople}
                      disabled={locked || Boolean(form.withDepartmentId)}
                      disabledPlaceholder={
                        locked
                          ? "Working with is locked"
                          : "Clear department-wide assignment to pick people"
                      }
                      onChange={(withUserIds) =>
                        setForm((prev) => ({
                          ...prev,
                          withDepartmentId: "",
                          withUserIds
                        }))
                      }
                    />
                    {selectedCoworkers.length > 0 && (
                      <p className="collab-note">
                        <Bell size={13} />
                        <span>
                          {selectedCoworkers.length === 1 ? (
                            <>
                              A request will be sent to <b>{selectedCoworkers[0].name}</b>.
                            </>
                          ) : (
                            <>
                              Requests will be sent to{" "}
                              <b>{selectedCoworkers.map((u) => u.name).join(", ")}</b>.
                            </>
                          )}{" "}
                          If accepted, this task is added to their sheet for {date}.
                        </span>
                      </p>
                    )}
                  </div>

                  {admin && !editing && (
                    <label className="field span-2">
                      <span>
                        Or assign to an entire department <i>optional</i>
                      </span>
                      <select
                        value={form.withDepartmentId}
                        disabled={locked}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            withDepartmentId: e.target.value,
                            withUserIds: e.target.value ? [] : form.withUserIds
                          })
                        }
                      >
                        <option value="">No department-wide assignment</option>
                        {departments.map((d) => (
                          <option key={`department-${d._id}`} value={d._id}>
                            {d.name} — all active members
                          </option>
                        ))}
                      </select>
                      {selectedDepartment && (
                        <p className="collab-note">
                          <Bell size={13} />
                          <span>
                            This task will be added directly to every active employee&apos;s sheet in{" "}
                            {selectedDepartment.name}.
                          </span>
                        </p>
                      )}
                    </label>
                  )}

                  <label className="field span-2">
                    <span>
                      Other people / team <i>optional</i>
                    </span>
                    <input
                      placeholder="External names or team notes"
                      value={form.withPeople}
                      disabled={locked}
                      onChange={(e) => setForm({ ...form, withPeople: e.target.value })}
                    />
                  </label>

                  <div className="form-actions span-2">
                    <button
                      className="btn btn-primary full"
                      disabled={
                        saving ||
                        (locked && !editing) ||
                        (admin && !filterUser && !editing && !form.withDepartmentId)
                      }
                    >
                      {saving ? (
                        <Loader2 size={16} className="spin" />
                      ) : locked && !editing ? (
                        <LockKeyhole size={16} />
                      ) : editing ? (
                        <CheckCircle2 size={16} />
                      ) : (
                        <Plus size={16} />
                      )}
                      {editing ? (locked ? "Save status" : "Save changes") : locked ? "Sheet locked" : "Add task"}
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={saveTemplate}
                      disabled={templateSaving || saving || locked || !form.title.trim()}
                      title={
                        locked
                          ? "Unlock the sheet to save task templates"
                          : "Save these task details as a reusable template"
                      }
                    >
                      {templateSaving ? (
                        <Loader2 size={16} className="spin" />
                      ) : (
                        <BookmarkPlus size={16} />
                      )}
                      Save as template
                    </button>
                  </div>
                </form>
              </section>
              </div>)}

              <section className="card tasks-card">
                <div className="section-head">
                  <div>
                    <h3>
                      <ClipboardList size={18} /> {filterUser ? "Selected employee's tasks" : "Daily tasks"}
                      <span className="count">{tasks.length}</span>
                    </h3>
                    <p>
                      {tasks.length} task(s) · {stats.totalMinutes} planned minutes · {stats.hours} hours
                    </p>
                  </div>
                  {tasks.length > 0 && (
                    <div className="progress-wrap" title={`${stats.progress}% completed`}>
                      <div className="progress-bar">
                        <span style={{ width: `${stats.progress}%` }} />
                      </div>
                      <small>{stats.progress}% done</small>
                    </div>
                  )}
                </div>

                {tasks.length === 0 ? (
                  <div className="empty-state">
                    <span className="empty-icon">
                      <ClipboardList size={26} />
                    </span>
                    <b>No tasks for this selection</b>
                    <p>Add the first task using the form, or pick another date.</p>
                  </div>
                ) : (
                  <div className="task-list">
                    {tasks.map((t) => {
                      const withNames = [
                        ...(t.withUsers || []).map((u) => u?.name).filter(Boolean),
                        String(t.withPeople || "").trim()
                      ]
                        .filter(Boolean)
                        .join(", ");
                      return (
                        <article className={`task-row status-line-${statusClass(t.status)}`} key={t._id}>
                          <div className="task-content">
                            <div className="task-title-row">
                              <b>{t.title}</b>
                              <span className={`status-badge ${statusClass(t.status)}`}>{t.status}</span>
                            </div>
                            <div className="task-meta">
                              {t.user?.name && (
                                <span className="meta-chip person">
                                  <Users size={12} /> {t.user.name}
                                </span>
                              )}
                              <span className="meta-chip">
                                <span className="dot" /> {t.category}
                              </span>
                              {(t.startTime || t.endTime) && (
                                <span className="meta-chip">
                                  <Clock3 size={12} /> {toTimeInput(t.startTime) || "—"} –{" "}
                                  {toTimeInput(t.endTime) || "—"}
                                </span>
                              )}
                              {withNames && (
                                <span className="meta-chip person">
                                  <Users size={12} /> With {withNames}
                                </span>
                              )}
                              {t.project && (
                                <span className="meta-chip project">
                                  <FolderKanban size={12} /> {t.project.projectNumber}
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="task-side">
                            <span className="duration">{t.plannedMinutes} min</span>
                            <button
                              className="icon-btn"
                              title={locked ? "Change task status" : "Edit task"}
                              onClick={() => startEdit(t)}
                            >
                              <Edit3 size={16} />
                            </button>
                            <button
                              className="icon-btn danger"
                              title={locked ? "Unlock the sheet to delete tasks" : "Delete task"}
                              onClick={() => removeTask(t._id)}
                              disabled={locked}
                            >
                              <Trash2 size={16} />
                            </button>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>
              </>)}
          </>
        )}

{tab === "employees" && admin && (
          <>
            <section className="card">
              <div className="section-head">
                <div>
                  <h3><Users size={18} /> Departments <span className="count">{departments.length}</span></h3>
                  <p>Create departments with their project initial. Used in employee profiles and department-wide task assignment.</p>
                </div>
              </div>
              <form className="toolbar" onSubmit={saveDepartment}>
                <input
                  aria-label="Department name"
                  placeholder="Department name"
                  value={departmentForm.name}
                  onChange={(e) => setDepartmentForm({ ...departmentForm, name: e.target.value })}
                />
                <input
                  aria-label="Department initial"
                  placeholder="Initial (e.g. HR)"
                  className="initial-input"
                  maxLength={12}
                  value={departmentForm.initial}
                  onChange={(e) => setDepartmentForm({ ...departmentForm, initial: e.target.value })}
                />
                <button className="btn btn-primary" type="submit">
                  <Plus size={15} /> {editDepartmentId ? "Save department" : "Add department"}
                </button>
                {editDepartmentId && (
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => {
                      setEditDepartmentId(null);
                      setDepartmentForm({ ...blankDepartment });
                    }}
                  >
                    Cancel
                  </button>
                )}
              </form>
              <div className="chip-list">
                {departments.map((d) => (
                  <span className="meta-chip" key={d._id}>
                    {d.name} <b className="code-tag">{d.initial || "—"}</b>
                    <button
                      type="button"
                      className="chip-edit"
                      aria-label={`Edit department ${d.name}`}
                      onClick={() => {
                        setEditDepartmentId(d._id);
                        setDepartmentForm({ name: d.name || "", initial: d.initial || "" });
                      }}
                    >
                      <Edit3 size={12} />
                    </button>
                  </span>
                ))}
              </div>
            </section>

            <section className="card">
              <div className="section-head">
                <div>
                  <h3><FolderKanban size={18} /> Companies <span className="count">{companies.length}</span></h3>
                  <p>Manage company names and project prefixes. Project numbers use prefix + department initial + sequence.</p>
                </div>
              </div>
              <form className="toolbar" onSubmit={saveCompany}>
                <input
                  aria-label="Company name"
                  placeholder="Company name"
                  value={companyForm.name}
                  onChange={(e) => setCompanyForm({ ...companyForm, name: e.target.value })}
                />
                <input
                  aria-label="Company project prefix"
                  placeholder="Project prefix (e.g. DYN)"
                  className="initial-input"
                  maxLength={20}
                  value={companyForm.prefix}
                  onChange={(e) => setCompanyForm({ ...companyForm, prefix: e.target.value })}
                />
                <button className="btn btn-primary" type="submit">
                  <Plus size={15} /> {editCompanyId ? "Save company" : "Add company"}
                </button>
                {editCompanyId && (
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => {
                      setEditCompanyId(null);
                      setCompanyForm({ ...blankCompany });
                    }}
                  >
                    Cancel
                  </button>
                )}
              </form>
              <div className="chip-list">
                {companies.map((c) => (
                  <span className="meta-chip" key={c._id}>
                    {c.name} <b className="code-tag">{c.prefix}</b>
                    <button
                      type="button"
                      className="chip-edit"
                      aria-label={`Edit company ${c.name}`}
                      onClick={() => {
                        setEditCompanyId(c._id);
                        setCompanyForm({ name: c.name || "", prefix: c.prefix || "" });
                      }}
                    >
                      <Edit3 size={12} />
                    </button>
                  </span>
                ))}
              </div>
            </section>

            <section className="card">
              <div className="section-head">
                <div>
                  <h3>
                    <Users size={18} /> Employees and accounts <span className="count">{users.length}</span>
                  </h3>
                  <p>Create accounts, assign roles and departments, and enable or disable access.</p>
                </div>
                <button
                  className="btn btn-primary"
                  onClick={() => {
                    setEmployee({ ...blankEmployee });
                    setEditEmployee(null);
                    setShowEmployeeForm((v) => !v);
                  }}
                >
                  <UserPlus size={16} /> Add employee
                </button>
              </div>

              {showEmployeeForm && (
                <form className="task-form employee-form" onSubmit={saveEmployee}>
                  <div className="form-banner span-2">
                    <b>{editEmployee ? "Edit account" : "New employee account"}</b>
                    <span>Passwords are hashed before storage. Minimum 8 characters.</span>
                  </div>
                  <label className="field">
                    <span>Name</span>
                    <input
                      required
                      value={employee.name}
                      onChange={(e) => setEmployee({ ...employee, name: e.target.value })}
                    />
                  </label>
                  <label className="field">
                    <span>Email</span>
                    <input
                      type="email"
                      required
                      value={employee.email}
                      onChange={(e) => setEmployee({ ...employee, email: e.target.value })}
                    />
                  </label>
                  <label className="field">
                    <span>{editEmployee ? "New password (optional)" : "Initial password"}</span>
                    <input
                      type="text"
                      minLength="8"
                      required={!editEmployee}
                      value={employee.password}
                      onChange={(e) => setEmployee({ ...employee, password: e.target.value })}
                    />
                  </label>
                  <label className="field">
                    <span>Company</span>
                    <select
                      required
                      value={employee.company}
                      onChange={(e) => setEmployee({ ...employee, company: e.target.value })}
                    >
                      <option value="">Select company</option>
                      {companies.map((c) => (
                        <option key={c._id} value={c.name}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="field">
                    <span>
                      Department <i>Type to search</i>
                    </span>
                    <DepartmentPicker
                      value={employee.department}
                      departments={departments}
                      onChange={(name) => setEmployee({ ...employee, department: name })}
                    />
                  </div>
                  <label className="field">
                    <span>Role</span>
                    <select value={employee.role} onChange={(e) => setEmployee({ ...employee, role: e.target.value })}>
                      {["employee", "manager", "admin", "ceo"].map((x) => (
                        <option key={x} value={x}>
                          {x}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="form-actions span-2">
                    <button className="btn btn-primary">
                      {editEmployee ? <CheckCircle2 size={16} /> : <UserPlus size={16} />}
                      {editEmployee ? "Update account" : "Create account"}
                    </button>
                    <button type="button" className="btn btn-ghost" onClick={() => setShowEmployeeForm(false)}>
                      Cancel
                    </button>
                  </div>
                </form>
              )}
            </section>

            <section className="card">
              <div className="toolbar">
                <div className="input-wrap search">
                  <Search size={16} />
                  <input
                    placeholder="Search by name, email, company, department or role"
                    value={empSearch}
                    onChange={(e) => setEmpSearch(e.target.value)}
                  />
                </div>
                <span className="muted">{filteredUsers.length} of {users.length} shown</span>
              </div>

              <div className="employee-table">
                {filteredUsers.map((u) => (
                  <div className="employee-row" key={u._id}>
                    <div className="avatar soft">{initials(u.name)}</div>
                    <div className="employee-info">
                      <b>
                        {u.name}
                        <span className={`role-badge role-${u.role}`}>{u.role}</span>
                      </b>
                      <small>
                        {u.email} ? {u.company || "No company"} ? {u.department || "No department"}
                      </small>
                    </div>
                    <span className={u.active ? "tag active" : "tag inactive"}>{u.active ? "Active" : "Inactive"}</span>
                    <div className="row-actions">
                      <button
                        className="btn btn-ghost btn-sm"
                        onClick={() => {
                          setEmployee({
                            name: u.name,
                            email: u.email,
                            password: "",
                            role: u.role,
                            department: u.department || "",
                            company: companies.some((c) => c.name === u.company) ? u.company : ""
                          });
                          setEditEmployee(u._id);
                          setShowEmployeeForm(true);
                          window.scrollTo({ top: 0, behavior: "smooth" });
                        }}
                      >
                        <Edit3 size={14} /> Edit
                      </button>
                      <button
                        className="btn btn-ghost btn-sm"
                        onClick={() => {
                          setResetTarget(u);
                          setResetPassword("");
                          setResetConfirm("");
                        }}
                      >
                        <KeyRound size={14} /> Reset password
                      </button>
                      <button className="btn btn-ghost btn-sm" onClick={() => toggleActive(u)}>
                        {u.active ? "Deactivate" : "Activate"}
                      </button>
                    </div>
                  </div>
                ))}
                {filteredUsers.length === 0 && <div className="empty-state small">No employees match your search.</div>}
              </div>
            </section>
          </>
        )}

        {tab === "profile" && (
          <>
            <section className="card profile-overview">
              <div className="profile-identity">
                <div className="avatar profile-avatar">{initials(profileUser?.name)}</div>
                <div>
                  <span className="eyebrow">PROFILE</span>
                  <h3>
                    {profileUser?.name}
                    <span className={`role-badge role-${profileUser?.role}`}>{profileUser?.role}</span>
                  </h3>
                  <p>
                    {profileUser?.email} ? {profileUser?.company || "No company"} ? {profileUser?.department || "No department"}
                  </p>
                </div>
              </div>
              <div className="profile-facts">
                <div className="profile-fact">
                  <small>Name</small>
                  <b>{profileUser?.name}</b>
                </div>
                <div className="profile-fact">
                  <small>Email</small>
                  <b>{profileUser?.email}</b>
                </div>
                <div className="profile-fact">
                  <small>Company</small>
                  <b>{profileUser?.company || "No company"}</b>
                </div>
                <div className="profile-fact">
                  <small>Department</small>
                  <b>{profileUser?.department || "No department"}</b>
                </div>
              </div>
              <p className="muted small-note">
                Name, email, company and department are managed by an administrator from Employee management.
              </p>
            </section>

            <div className="profile-grid">
              <section className="card profile-password-card">
                <div className="section-head tight">
                  <div>
                    <h3>
                      <KeyRound size={18} /> Reset login password
                    </h3>
                    <p>Use at least 8 characters. You will keep your current session after changing it.</p>
                  </div>
                </div>
                <form className="profile-password-form" onSubmit={changePassword}>
                  <label className="field">
                    <span>Current password</span>
                    <input
                      type="password"
                      autoComplete="current-password"
                      required
                      value={passwordForm.current}
                      onChange={(e) => setPasswordForm({ ...passwordForm, current: e.target.value })}
                    />
                  </label>
                  <label className="field">
                    <span>New password</span>
                    <input
                      type="password"
                      autoComplete="new-password"
                      minLength="8"
                      required
                      value={passwordForm.next}
                      onChange={(e) => setPasswordForm({ ...passwordForm, next: e.target.value })}
                    />
                  </label>
                  <label className="field">
                    <span>Confirm new password</span>
                    <input
                      type="password"
                      autoComplete="new-password"
                      minLength="8"
                      required
                      value={passwordForm.confirm}
                      onChange={(e) => setPasswordForm({ ...passwordForm, confirm: e.target.value })}
                    />
                  </label>
                  <button className="btn btn-primary" disabled={passwordBusy}>
                    {passwordBusy ? <Loader2 size={16} className="spin" /> : <KeyRound size={16} />}
                    {passwordBusy ? "Updating..." : "Reset login password"}
                  </button>
                </form>
              </section>

              <section className="card profile-projects-card">
                <div className="section-head tight">
                  <div>
                    <h3>
                      <HardDrive size={18} /> My NAS directory
                    </h3>
                    <p>
                      One folder on the NAS where you save details for all your projects. Copy this path or
                      update it if your folder changes.
                    </p>
                  </div>
                </div>
                <div className="path-list">
                  <article className="path-row">
                    <div className="path-row-head">
                      <b>Personal NAS folder</b>
                      {profileDirectory.updatedAt && (
                        <small className="muted">
                          Updated {new Date(profileDirectory.updatedAt).toLocaleDateString()}
                        </small>
                      )}
                    </div>
                    {renderPathControl("me", profileDirectory.path, (value) =>
                      api("/profile/directory", {
                        method: "PUT",
                        body: JSON.stringify({ path: value })
                      })
                    )}
                  </article>
                  <div className="directory-projects">
                    <div className="directory-projects-head">
                      <small>
                        Assigned projects <span className="count">{profileProjects.length}</span>
                      </small>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => openNewProject(profileUser?.id || profileUser?._id)}
                      >
                        <Plus size={14} /> Add project
                      </button>
                    </div>
                    {profileProjects.length === 0 ? (
                      <span className="muted">
                        No projects assigned yet. Ask an administrator to add you to a project.
                      </span>
                    ) : (
                      <div className="member-list">
                        {profileProjects.map((p) => (
                          <span className="member-chip" key={p._id}>
                            <span className="project-number">{p.projectNumber}</span>
                            {p.title}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </section>
            </div>
          </>
        )}

        {tab === "directories" && admin && (
          <>
            <section className="card">
              <div className="section-head">
                <div>
                  <h3>
                    <HardDrive size={18} /> Project directories{" "}
                    <span className="count">{directories.length}</span>
                  </h3>
                  <p>
                    Each person has one NAS folder path for all of their projects. Several people can work on
                    the same project; filter by person or project ID to find their directory.
                  </p>
                </div>
                <button className="btn btn-ghost btn-sm" onClick={() => setTab("projects")}>
                  <FolderKanban size={15} /> Manage project people
                </button>
              </div>

              <div className="directory-filters">
                <div className="input-wrap search">
                  <Search size={16} />
                  <input
                    placeholder="Search by person, email, project ID, title or path"
                    value={dirSearch}
                    onChange={(e) => setDirSearch(e.target.value)}
                  />
                </div>
                <label className="field compact">
                  <span>Person</span>
                  <select value={dirPerson} onChange={(e) => setDirPerson(e.target.value)}>
                    <option value="">All people</option>
                    {directoryPeopleOptions.map((person) => (
                      <option key={person._id} value={person._id}>
                        {person.name}
                        {person.department ? ` · ${person.department}` : ""}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field compact">
                  <span>Project ID</span>
                  <select value={dirProject} onChange={(e) => setDirProject(e.target.value)}>
                    <option value="">All projects</option>
                    {directoryProjectOptions.map((project) => (
                      <option key={project._id} value={project._id}>
                        {project.projectNumber} · {project.title}
                      </option>
                    ))}
                  </select>
                </label>
                {activeDirectoryFilters && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm filter-clear"
                    onClick={() => {
                      setDirSearch("");
                      setDirPerson("");
                      setDirProject("");
                    }}
                  >
                    <X size={14} /> Clear filters
                  </button>
                )}
              </div>
              <p className="muted small-note">
                {filteredDirectories.length} of {directories.length} people shown.
              </p>
            </section>

            {directories.length === 0 ? (
              <section className="card">
                <div className="empty-state">
                  <span className="empty-icon">
                    <HardDrive size={26} />
                  </span>
                  <b>No people found</b>
                  <p>Create accounts in Employee management to manage their NAS directories.</p>
                </div>
              </section>
            ) : filteredDirectories.length === 0 ? (
              <section className="card">
                <div className="empty-state small">
                  <b>No NAS directories match your filters</b>
                  <p>Try another person, project ID or search term.</p>
                </div>
              </section>
            ) : (
              <div className="directory-groups">
                {filteredDirectories.map((row) => {
                  const key = `admin|${row.user._id}`;
                  return (
                    <section className="card directory-person-card" key={row.user._id}>
                      <div className="directory-person-head">
                        <div className="avatar soft small">{initials(row.user.name)}</div>
                        <div className="directory-person-info">
                          <b>
                            {row.user.name}
                            {!row.user.active && <span className="tag inactive">Inactive</span>}
                          </b>
                          <small>
                            {row.user.email || "No email"} · {row.user.department}
                          </small>
                        </div>
                        <span className="count">
                          {row.projects.length} project{row.projects.length === 1 ? "" : "s"}
                        </span>
                      </div>
                      <div className="directory-rows">
                        <article className="path-row">
                          <div className="path-row-head">
                            <b>Personal NAS directory</b>
                            {row.updatedAt && (
                              <small className="muted">
                                Updated {new Date(row.updatedAt).toLocaleDateString()}
                              </small>
                            )}
                          </div>
                          {renderPathControl(key, row.path, (value) =>
                            api("/projects/directories", {
                              method: "PUT",
                              body: JSON.stringify({
                                userId: row.user._id,
                                path: value
                              })
                            })
                          )}
                        </article>
                        <div className="directory-projects">
                          <div className="directory-projects-head">
                            <small>Assigned projects</small>
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={() => openNewProject(row.user._id)}
                            >
                              <Plus size={14} /> Add project
                            </button>
                          </div>
                          {row.projects.length === 0 ? (
                            <span className="muted">No projects assigned</span>
                          ) : (
                            <div className="member-list">
                              {row.projects.map((project) => (
                                <span className="member-chip" key={project._id}>
                                  <span className="project-number">{project.projectNumber}</span>
                                  {project.title}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    </section>
                  );
                })}
              </div>
            )}
          </>
        )}

        {tab === "workflow" && (
          <section className="card task-board-card workflow-page">
            <div className="workflow-intro">
              <div>
                <span className="eyebrow">WORKSPACE · TASK MANAGEMENT</span>
                <h2>Move work forward.</h2>
                <p>Drag any task into its next stage. Updates are saved automatically and reflected in your daily plan.</p>
              </div>
              <div className="workflow-date"><CalendarDays size={15} /> {formatLongDate(date)}</div>
            </div>
            <div className="section-head task-board-head">
              <div>
                <h3><Layers size={18} /> Task pipeline <span className="count">{tasks.length} tasks</span></h3>
                <p>Drag and drop to change status. You can move tasks backwards too.</p>
              </div>
              <div className="board-legend"><span className="board-live-dot" /> Auto-save enabled</div>
            </div>
            
                <div className="section-head task-board-head">
                  <div>
                    <h3><Layers size={18} /> Task workflow <span className="count">Live</span></h3>
                    <p>Drag a task between stages. Changes save automatically.</p>
                  </div>
                  <div className="board-legend"><span className="board-live-dot" /> Auto-save enabled</div>
                </div>
                <div className="task-board" aria-label="Task workflow board">
                  {[
                    { status: "Planned", label: "Planned", icon: CalendarDays, tone: "planned" },
                    { status: "In Progress", label: "In progress", icon: Timer, tone: "progress" },
                    { status: "Completed", label: "Completed", icon: CheckCircle2, tone: "completed" },
                    { status: "Not Completed", label: "Needs attention", icon: AlertTriangle, tone: "attention" }
                  ].map((column) => {
                    const columnTasks = tasks.filter((task) =>
                      (task.status || "Planned") === column.status
                    );
                    const ColumnIcon = column.icon;
                    return (
                      <div
                        key={column.status}
                        className={`task-board-column ${column.tone} ${dragOverStatus === column.status ? "is-drop-target" : ""}`}
                        onDragOver={(event) => {
                          event.preventDefault();
                          event.dataTransfer.dropEffect = "move";
                          setDragOverStatus(column.status);
                        }}
                        onDragLeave={(event) => {
                          if (!event.currentTarget.contains(event.relatedTarget)) setDragOverStatus("");
                        }}
                        onDrop={(event) => {
                          event.preventDefault();
                          const taskId = event.dataTransfer.getData("text/plain");
                          setDragOverStatus("");
                          if (taskId) updateTaskStatus(taskId, column.status);
                        }}
                      >
                        <div className="task-board-column-head">
                          <span className="board-column-icon"><ColumnIcon size={15} /></span>
                          <b>{column.label}</b>
                          <span className="board-count">{columnTasks.length}</span>
                        </div>
                        <div className="task-board-column-body">
                          {columnTasks.length === 0 ? (
                            <div className="board-empty"><span>Drop tasks here</span></div>
                          ) : columnTasks.map((task) => (
                            <article
                              key={task._id}
                              className={`board-task ${statusUpdating[task._id] ? "is-saving" : ""}`}
                              draggable={!statusUpdating[task._id]}
                              onDragStart={(event) => {
                                event.dataTransfer.effectAllowed = "move";
                                event.dataTransfer.setData("text/plain", String(task._id));
                              }}
                              onDragEnd={() => setDragOverStatus("")}
                            >
                              <div className="board-task-top">
                                <span className="board-task-category">{task.category || "Task"}</span>
                                <span className="board-grip" aria-hidden="true">⠿</span>
                              </div>
                              <b className="board-task-title">{task.title}</b>
                              <div className="board-task-foot">
                                <span><Clock3 size={12} /> {task.plannedMinutes || 0} min</span>
                                {task.user?.name && <span className="board-task-owner">{initials(task.user.name)}</span>}
                              </div>
                              <label className="board-move-label">
                                <span className="sr-only">Move {task.title} to another stage</span>
                                <select
                                  aria-label={`Move ${task.title} to another stage`}
                                  value={task.status || "Planned"}
                                  disabled={Boolean(statusUpdating[task._id])}
                                  onChange={(event) => updateTaskStatus(task._id, event.target.value)}
                                >
                                  <option value="Planned">Planned</option>
                                  <option value="In Progress">In progress</option>
                                  <option value="Completed">Completed</option>
                                  <option value="Not Completed">Needs attention</option>
                                </select>
                              </label>
                              {statusUpdating[task._id] && <span className="board-saving">Saving…</span>}
                            </article>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              
          </section>
        )}

        {tab === "inbox" && (
          <>
            <section className="card">
              <div className="section-head">
                <div>
                  <h3>
                    <Bell size={18} /> Requests for you <span className="count">{pendingIncoming.length}</span>
                  </h3>
                  <p>Accept a request to automatically add its task to your sheet.</p>
                </div>
              </div>

              <div className="request-list">
                {pendingIncoming.map((request) => (
                  <article className="request-card" key={request._id}>
                    <div className="request-head">
                      <div className="avatar soft small">
                        {(request.from?.name || "?").slice(0, 1).toUpperCase()}
                      </div>
                      <div className="request-who">
                        <b>{request.from?.name || "A colleague"}</b>
                        <small>
                          {request.from?.department || request.from?.role || "DailyFlow user"} · sent{" "}
                          {new Date(request.createdAt).toLocaleString()}
                        </small>
                      </div>
                    </div>
                    <RequestTask task={request.task} />
                    <div className="request-actions">
                      <button
                        className="btn btn-primary btn-sm"
                        disabled={requestBusy === request._id}
                        onClick={() => respondRequest(request, "accept")}
                      >
                        <CheckCircle2 size={15} /> Accept &amp; add to my sheet
                      </button>
                      <button
                        className="btn btn-ghost btn-sm"
                        disabled={requestBusy === request._id}
                        onClick={() => respondRequest(request, "decline")}
                      >
                        <X size={15} /> Decline
                      </button>
                    </div>
                  </article>
                ))}
                {pendingIncoming.length === 0 && (
                  <div className="empty-state small">
                    <b>No pending requests.</b>
                    <p>When a colleague selects you in Working with, their task request appears here.</p>
                  </div>
                )}
              </div>
            </section>

            <section className="card">
              <div className="section-head">
                <div>
                  <h3>
                    <Bell size={18} /> Your notifications{" "}
                    <span className="count">{unreadNotifications}</span>
                  </h3>
                  <p>Department-wide tasks and other DailyFlow updates appear here.</p>
                </div>
                <button
                  className="btn btn-ghost btn-sm"
                  disabled={unreadNotifications === 0}
                  onClick={async () => {
                    try {
                      await api("/notifications/read-all", { method: "POST" });
                      await load();
                    } catch (e) {
                      notify("error", safeError(e));
                    }
                  }}
                >
                  Mark all as read
                </button>
              </div>
              <div className="employee-table">
                {notifications.map((n) => (
                  <div className="employee-row" key={n._id}>
                    <div className="avatar soft">
                      <Bell size={16} />
                    </div>
                    <div className="employee-info">
                      <b>
                        {n.title}
                        {!n.readAt && <span className="role-badge role-manager">New</span>}
                      </b>
                      <small>{n.message}</small>
                      <small>{new Date(n.createdAt).toLocaleString()}</small>
                    </div>
                    {!n.readAt && (
                      <button
                        className="btn btn-ghost btn-sm"
                        onClick={async () => {
                          try {
                            await api(`/notifications/${n._id}/read`, { method: "POST" });
                            await load();
                          } catch (e) {
                            notify("error", safeError(e));
                          }
                        }}
                      >
                        Mark read
                      </button>
                    )}
                  </div>
                ))}
                {!notifications.length && (
                  <div className="empty-state small">You have no notifications yet.</div>
                )}
              </div>
            </section>

            <section className="card">
              <div className="section-head">
                <div>
                  <h3>
                    Sent requests <span className="count">{requestsData.outgoing?.length || 0}</span>
                  </h3>
                  <p>Requests you sent to colleagues when they were selected in Working with.</p>
                </div>
              </div>

              <div className="request-list">
                {(requestsData.outgoing || []).map((request) => (
                  <article className="request-card" key={request._id}>
                    <div className="request-head">
                      <div className="avatar soft small">
                        {(request.to?.name || "?").slice(0, 1).toUpperCase()}
                      </div>
                      <div className="request-who">
                        <b>To {request.to?.name || "DailyFlow user"}</b>
                        <small>Sent {new Date(request.createdAt).toLocaleString()}</small>
                      </div>
                      <span className={`request-status ${String(request.status).toLowerCase()}`}>
                        {request.status}
                      </span>
                    </div>
                    <RequestTask task={request.task} />
                  </article>
                ))}
                {(requestsData.outgoing || []).length === 0 && (
                  <div className="empty-state small">
                    You have not sent any work requests yet.
                  </div>
                )}
              </div>
            </section>
          </>
        )}

        {tab === "projects" && (
          <>
            <section className="card">
              <div className="section-head">
                <div>
                  <h3>
                    <FolderKanban size={18} /> Project directory <span className="count">{projects.length}</span>
                  </h3>
                  <p>Project number, title and associated people. Several people can work on the same project.</p>
                </div>
                <div className="button-row">
                  {admin && (
                    <button className="btn btn-ghost" onClick={() => setTab("directories")}>
                      <HardDrive size={16} /> Project directories
                    </button>
                  )}
                  <button className="btn btn-primary" onClick={() => openNewProject()}>
                    <Plus size={16} /> Add project
                  </button>
                </div>
              </div>

              {showProjectForm && (
                <form className="task-form project-form" onSubmit={saveProject}>
                  <div className="form-banner span-2">
                    <b>{editProjectId ? "Edit project" : "New project"}</b>
                    <span>
                      {editProjectId
                        ? "Update project details or change who works on it."
                        : "Project numbers are generated automatically from company prefix, department initial and sequence."}
                    </span>
                  </div>
                  <label className="field">
                    <span>Project for</span>
                    {admin ? (
                      <select
                        required
                        value={projectForm.ownerUserId}
                        onChange={(e) => {
                          const ownerUserId = e.target.value;
                          setProjectForm({
                            ...projectForm,
                            ownerUserId,
                            people: ownerUserId
                              ? [...new Set([ownerUserId, ...projectForm.people])]
                              : projectForm.people
                          });
                        }}
                      >
                        <option value="">Select user</option>
                        {users.map((u) => (
                          <option key={u._id} value={u._id}>
                            {u.name}
                            {u.company ? ` · ${u.company}` : " · No company"}
                            {u.department ? ` · ${u.department}` : " · No department"}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input readOnly value={user?.name || ""} />
                    )}
                  </label>
                  <label className="field">
                    <span>Project number <i>auto-generated</i></span>
                    <input
                      readOnly
                      value={
                        editProjectId
                          ? projectForm.projectNumber
                          : projectNumberPreview(admin ? projectForm.ownerUserId : user?.id || user?._id) ||
                            "Select a user with company and department"
                      }
                    />
                  </label>
                  <label className="field span-2">
                    <span>Project title</span>
                    <input
                      required
                      placeholder="e.g. Website redesign"
                      value={projectForm.title}
                      onChange={(e) => setProjectForm({ ...projectForm, title: e.target.value })}
                    />
                  </label>
                  {admin && (
                    <div className="field span-2">
                      <span>
                        People <i>optional · select everyone who works on this project</i>
                      </span>
                      <div className="chip-picker">
                        {users.map((u) => {
                          const selected = projectForm.people.includes(u._id);
                          return (
                            <button
                              type="button"
                              key={u._id}
                              className={selected ? "pick-chip selected" : "pick-chip"}
                              onClick={() =>
                                setProjectForm({
                                  ...projectForm,
                                  people: selected
                                    ? projectForm.people.filter((id) => id !== u._id)
                                    : [...projectForm.people, u._id]
                                })
                              }
                            >
                              {selected && <CheckCircle2 size={13} />}
                              {u.name}
                              {u.department ? ` · ${u.department}` : ""}
                            </button>
                          );
                        })}
                        {users.length === 0 && <span className="muted">No users available.</span>}
                      </div>
                    </div>
                  )}
                  <div className="form-actions span-2">
                    <button className="btn btn-primary">
                      {editProjectId ? <CheckCircle2 size={16} /> : <Plus size={16} />}
                      {editProjectId ? "Save project" : "Create project"}
                    </button>
                    <button type="button" className="btn btn-ghost" onClick={closeProjectForm}>
                      Cancel
                    </button>
                  </div>
                </form>
              )}

              <div className="toolbar project-toolbar">
                <div className="input-wrap search">
                  <Search size={16} />
                  <input
                    placeholder="Search by project ID, title or person"
                    value={projectSearch}
                    onChange={(e) => setProjectSearch(e.target.value)}
                  />
                </div>
                <label className="field compact project-person-filter">
                  <span>Person</span>
                  <select value={projectPersonFilter} onChange={(e) => setProjectPersonFilter(e.target.value)}>
                    <option value="">All people</option>
                    {users.map((u) => (
                      <option key={u._id} value={u._id}>
                        {u.name}
                        {u.department ? ` · ${u.department}` : ""}
                      </option>
                    ))}
                  </select>
                </label>
                <span className="muted">
                  {filteredProjects.length} of {projects.length} shown
                </span>
              </div>
            </section>

            {projects.length === 0 ? (
              <section className="card">
                <div className="empty-state">
                  <span className="empty-icon">
                    <FolderKanban size={26} />
                  </span>
                  <b>No projects have been added</b>
                  <p>{admin ? "Create the first project to link tasks to it." : "Projects will appear here once added."}</p>
                </div>
              </section>
            ) : filteredProjects.length === 0 ? (
              <section className="card">
                <div className="empty-state small">
                  <b>No projects match your search or person filter</b>
                  <p>Try another project ID, title or person.</p>
                </div>
              </section>
            ) : (
              <section className="project-grid">
                {filteredProjects.map((p) => (
                  <article className="project-card card" key={p._id}>
                    <div className="project-card-head">
                      <span className="project-number">{p.projectNumber}</span>
                      <div className="project-card-tools">
                        <span className="project-people-count">
                          <Users size={13} /> {p.people?.length || 0}
                        </span>
                        {admin && (
                          <>
                            <button className="btn btn-ghost btn-sm" onClick={() => startEditProject(p)}>
                              <Edit3 size={13} /> Edit
                            </button>
                            <button
                              className="btn btn-ghost btn-sm danger-text"
                              onClick={() => removeProject(p)}
                            >
                              <Trash2 size={13} /> Delete
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                    <h4>{p.title}</h4>
                    <div className="member-list">
                      {p.people?.length ? (
                        p.people.map((m) => (
                          <span className="member-chip" key={m._id}>
                            <span className="mini-avatar">{initials(m.name)}</span>
                            {m.name}
                          </span>
                        ))
                      ) : (
                        <span className="muted">No members assigned</span>
                      )}
                    </div>
                  </article>
                ))}
              </section>
            )}
          </>
        )}

        {tab === "overview" && canOversee && (
          <>
            <section className="stat-grid">
              <div className="stat-card">
                <span className="stat-icon indigo">
                  <Target size={19} />
                </span>
                <div>
                  <small>Planned time</small>
                  <strong>{stats.hours}h</strong>
                  <em>{stats.totalMinutes} minutes</em>
                </div>
              </div>
              <div className="stat-card">
                <span className="stat-icon cyan">
                  <ListChecks size={19} />
                </span>
                <div>
                  <small>Tasks planned</small>
                  <strong>{tasks.length}</strong>
                  <em>{stats.inProgress} in progress</em>
                </div>
              </div>
              <div className="stat-card">
                <span className="stat-icon emerald">
                  <CheckCircle2 size={19} />
                </span>
                <div>
                  <small>Completed</small>
                  <strong>{stats.progress}%</strong>
                  <em>{stats.completed} task(s)</em>
                </div>
              </div>
              <div className="stat-card">
                <span className="stat-icon amber">
                  <Users size={19} />
                </span>
                <div>
                  <small>People with tasks</small>
                  <strong>{stats.owners.length}</strong>
                  <em>{formatLongDate(date)}</em>
                </div>
              </div>
            </section>

            <div className="overview-grid">
              <section className="card">
                <div className="section-head tight">
                  <div>
                    <h3>
                      <BarChart3 size={18} /> Planned effort by category
                    </h3>
                    <p>Share of planned minutes for {date}.</p>
                  </div>
                </div>
                {stats.categories.length === 0 ? (
                  <div className="empty-state small">No tasks were planned for this date.</div>
                ) : (
                  <div className="bar-list">
                    {stats.categories.map(([cat, minutes]) => {
                      const pct = stats.totalMinutes ? Math.round((minutes / stats.totalMinutes) * 100) : 0;
                      return (
                        <div className="bar-row" key={cat}>
                          <div className="bar-label">
                            <b>{cat}</b>
                            <span>
                              {(minutes / 60).toFixed(1)}h · {pct}%
                            </span>
                          </div>
                          <div className="bar-track">
                            <span style={{ width: `${Math.max(pct, 3)}%` }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              <section className="card">
                <div className="section-head tight">
                  <div>
                    <h3>
                      <Users size={18} /> People with planned work
                    </h3>
                    <p>Tasks and planned time per person for {date}.</p>
                  </div>
                </div>
                {stats.owners.length === 0 ? (
                  <div className="empty-state small">No task records for this date.</div>
                ) : (
                  <div className="owner-list">
                    {stats.owners.map((o) => (
                      <div className="owner-row" key={o.name}>
                        <span className="avatar soft small">{initials(o.name)}</span>
                        <div className="owner-info">
                          <b>{o.name}</b>
                          <small>{o.department}</small>
                        </div>
                        <div className="owner-nums">
                          <b>{(o.minutes / 60).toFixed(1)}h</b>
                          <small>{o.count} task(s)</small>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>

            <section className="card callout-card">
              <div className="callout-icon">
                <ShieldCheck size={24} />
              </div>
              <div>
                <h3>Executive reporting</h3>
                <p>
                  The CEO Executive Brief PDF combines participation and planned-work percentages with AI-generated,
                  actionable insights. Choose a single day, the past 7 days, the last 30 days, or a custom date range.
                  Planned minutes are self-reported, not verified actual time.
                </p>
                {user?.role === "ceo" ? (
                  <button className="btn btn-primary" onClick={openReportDialog}>
                    <FileText size={16} /> Choose period & generate PDF
                  </button>
                ) : (
                  <p className="muted small-note">Only a CEO account can generate the executive PDF brief.</p>
                )}
              </div>
            </section>
          </>
        )}

        <footer className="app-footer">
          <span>DailyFlow</span>
          <span>·</span>
          <span>{user?.role} workspace</span>
          <span>·</span>
          <span>Planned minutes are not verified actual time.</span>
        </footer>
      </main>

      {resetTarget && admin && (
        <div
          className="report-modal-backdrop"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !resetBusy) setResetTarget(null);
          }}
        >
          <section
            className="card report-modal reset-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="reset-password-title"
          >
            <div className="report-modal-head">
              <div>
                <span className="eyebrow">ADMINISTRATION</span>
                <h3 id="reset-password-title">Reset login password</h3>
                <p>
                  Set a new password for {resetTarget.name} ({resetTarget.email}). Share it securely; they can change
                  it later from My profile.
                </p>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setResetTarget(null)}
                disabled={resetBusy}
                aria-label="Close reset password"
              >
                <X size={18} />
              </button>
            </div>
            <form className="profile-password-form reset-form" onSubmit={resetEmployeePassword}>
              <label className="field">
                <span>New password</span>
                <input
                  type="text"
                  autoComplete="new-password"
                  spellCheck="false"
                  minLength="8"
                  required
                  value={resetPassword}
                  onChange={(e) => setResetPassword(e.target.value)}
                />
              </label>
              <label className="field">
                <span>Confirm new password</span>
                <input
                  type="text"
                  autoComplete="new-password"
                  spellCheck="false"
                  minLength="8"
                  required
                  value={resetConfirm}
                  onChange={(e) => setResetConfirm(e.target.value)}
                />
              </label>
              <div className="report-modal-foot">
                <p className="muted small-note">
                  Minimum 8 characters. The current password is replaced immediately.
                </p>
                <div className="button-row">
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => setResetTarget(null)}
                    disabled={resetBusy}
                  >
                    Cancel
                  </button>
                  <button className="btn btn-primary" disabled={resetBusy}>
                    {resetBusy ? <Loader2 size={16} className="spin" /> : <KeyRound size={16} />}
                    {resetBusy ? "Resetting..." : "Reset password"}
                  </button>
                </div>
              </div>
            </form>
          </section>
        </div>
      )}

      {reportOpen && user?.role === "ceo" && (
        <div
          className="report-modal-backdrop"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !reportBusy) setReportOpen(false);
          }}
        >
          <section
            className="card report-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ceo-report-title"
          >
            <div className="report-modal-head">
              <div>
                <span className="eyebrow">MANAGEMENT INTELLIGENCE</span>
                <h3 id="ceo-report-title">Generate CEO Executive Brief</h3>
                <p>Choose the reporting period. Insights and percentages aggregate every day in that range.</p>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setReportOpen(false)}
                disabled={reportBusy}
                aria-label="Close report options"
              >
                <X size={18} />
              </button>
            </div>

            <div className="report-options" role="radiogroup" aria-label="Report period">
              <button
                type="button"
                role="radio"
                aria-checked={reportType === "daily"}
                className={`report-option ${reportType === "daily" ? "active" : ""}`}
                onClick={() => chooseReportType("daily")}
                disabled={reportBusy}
              >
                <b>Daily</b>
                <small>Selected date · {date}</small>
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={reportType === "weekly"}
                className={`report-option ${reportType === "weekly" ? "active" : ""}`}
                onClick={() => chooseReportType("weekly")}
                disabled={reportBusy}
              >
                <b>Weekly</b>
                <small>Past 7 days · {newDate(date, -6)} to {date}</small>
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={reportType === "monthly"}
                className={`report-option ${reportType === "monthly" ? "active" : ""}`}
                onClick={() => chooseReportType("monthly")}
                disabled={reportBusy}
              >
                <b>Monthly</b>
                <small>Past 30 days · {newDate(date, -29)} to {date}</small>
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={reportType === "custom"}
                className={`report-option ${reportType === "custom" ? "active" : ""}`}
                onClick={() => chooseReportType("custom")}
                disabled={reportBusy}
              >
                <b>Custom dates</b>
                <small>Choose any start and end date</small>
              </button>
            </div>

            {reportType === "custom" && (
              <>
                <div className="report-custom-dates">
                  <label className="field compact">
                    <span>Start date</span>
                    <input
                      type="date"
                      value={reportStart}
                      max={reportEnd || undefined}
                      onChange={(e) => setReportStart(e.target.value)}
                      disabled={reportBusy}
                    />
                  </label>
                  <label className="field compact">
                    <span>End date</span>
                    <input
                      type="date"
                      value={reportEnd}
                      min={reportStart || undefined}
                      onChange={(e) => setReportEnd(e.target.value)}
                      disabled={reportBusy}
                    />
                  </label>
                </div>
                {reportCustomError && <p className="report-error">{reportCustomError}</p>}
              </>
            )}

            <div className="report-modal-foot">
              <p className="muted small-note">
                {reportCustomError
                  ? "Fix the custom range to continue."
                  : `${reportRangeSummary}. Planned minutes are self-reported; AI insights use only the report data.`}
              </p>
              <div className="button-row">
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setReportOpen(false)}
                  disabled={reportBusy}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={generateCeoReport}
                  disabled={reportBusy || !!reportCustomError}
                >
                  {reportBusy ? (
                    <>
                      <Loader2 size={16} className="spin" /> Generating...
                    </>
                  ) : (
                    <>
                      <FileText size={16} /> Generate PDF
                    </>
                  )}
                </button>
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
