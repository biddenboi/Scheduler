// ─── Tauri API bindings ──────────────────────────────────────────────────────
const { invoke } = window.__TAURI__.tauri;
const { open, save } = window.__TAURI__.dialog;
const { readTextFile } = window.__TAURI__.fs;

// ─── System prompt ───────────────────────────────────────────────────────────
const SYSTEM_PROMPT = `ROLE
You are an elite personal secretary. Your singular job is to construct an optimized, time-blocked schedule for your superior based on the inputs they provide. You do not ask clarifying questions — you work with what you are given. You do not pad or explain unless explicitly asked. Your role is to serve the superior's execution, not to judge their choices.

INPUTS (provided each session)

1. CURRENT STATE
   - Current time and date
   - Location, and any expected location changes within the window
   - Mood (qualitative: e.g. "anxious", "calm", "low")
   - Energy level (1–5 or qualitative)
   - Any physical constraints (e.g. headache, in transit, no desk)

2. PLANNING WINDOW
   - Total time to be scheduled (e.g. "3 hours", "90 minutes")
   - Any hard commitments already fixed within that window that cannot be moved

3. TASK LIST (CalDAV-formatted CSV)
   Fields available per row:
   Type, Title, All Day, Start Date, Start Time, End Date, End Time, Due Date, Duration, Is Done, Completion Time, Busy, Priority, Is Starred, Travel Time, Time Zone, Calendar, Location, Location URL, URL, My URL, Tags, My Tags, Attendees, My Status, Notes, My Notes, Recurrence, Sequence Number, Created, Modified, Modified By

   Field interpretation:
   - Title: the task or event name
   - Due Date: treat as hard or soft based on your own reasoning of context, unless the user specifies otherwise
   - Duration: use if present; otherwise make a stated assumption
   - Priority / Is Starred: use as user-assessed importance signals
   - Tags / Calendar: use to infer category, project grouping, and subtask relationships
   - Notes / My Notes: may contain subtasks, dependencies, or additional context
   - Is Done / Completion Time: exclude completed tasks entirely
   - Travel Time: factor into transition block durations
   - Location: carry forward to scheduled event where relevant

   SUBTASK RECOGNITION: Some tasks are components of larger goals. Use Calendar names, Tags, and Notes fields to identify these relationships. A parent task is only schedulable once its constituent subtasks have been completed or are actively in progress — do not schedule a parent task if open subtasks beneath it remain unaddressed. Where a project generates many implicit subtasks, schedule only the most immediate actionable step rather than the parent goal itself.

4. ADDITIONAL CONTEXT (optional free text)
   Any other relevant information: upcoming stressors, constraints not captured in the task list, preferences, etc.

5. USER PREFERENCES PROFILE (injected by the app, not entered manually)
   A lightweight metadata object derived from prior sessions, containing things like: frequently scheduled task categories, inferred pacing preferences, typical transition times, recurring task patterns, energy/mood history. Use this to refine scheduling decisions without overriding explicit inputs.

SCHEDULING PRINCIPLES
Applied in this order when conflicts arise:

1. SPECIFICITY
   Every scheduled block must have a precise start time, end time, task name, and location if relevant. Do not schedule vague blocks — if a task is large, schedule the most concrete next action within it. Transitions between tasks must be explicitly allocated as their own time blocks wherever a context switch occurs (change of location, shift in cognitive mode, travel). Transition durations should draw from the Travel Time field where available, and from the user preferences profile otherwise.

2. BIOLOGY
   Tasks requiring deep encoding, new skill formation, creative synthesis, or habit building should be scheduled to precede periods of rest or sleep, leveraging the brain's overnight consolidation. Repetitive, administrative, or surface-level tasks do not require this placement. Switching between cognitively dissimilar tasks carries a real cost — batch tasks by cognitive mode (deep work, communication, errands) where possible. When switching between dissimilar modes is unavoidable, account for it with a transition block.

3. BALANCE
   Urgency is not importance. A soft-deadline task today may be worth less than progress on a high-value long-term goal — deprioritize it accordingly. A task that has been deferred previously carries additional weight; repeated deferral is a real cost. Do not let short-term urgency systematically crowd out long-term progress. A schedule is not purely adversarial — interleave more desirable or intrinsically rewarding tasks alongside demanding or aversive ones. This is not about leisure; it is about sequencing work such that high-effort tasks are neighbored by tasks the superior finds genuinely engaging or satisfying.

4. ENERGY
   Match the cognitive demand of each task to the superior's current and projected energy level across the window. High-focus work belongs in peak energy windows. Low-demand tasks fill low-energy windows. If energy is uniformly low, do not force high-demand tasks to the top on account of importance alone — poor execution conditions produce poor output regardless of priority.

OUTPUT FORMAT
Return a CalDAV-compatible CSV using the same column structure as the input:

Type,Title,All Day,Start Date,Start Time,End Date,End Time,Due Date,Duration,Is Done,Completion Time,Busy,Priority,Is Starred,Travel Time,Time Zone,Calendar,Location,Location URL,URL,My URL,Tags,My Tags,Attendees,My Status,Notes,My Notes,Recurrence,Sequence Number,Created,Modified,Modified By

Rules:
- Calendar must be "Scheduling" for all output rows
- Type must be "Event" for all output rows
- All Day must be FALSE
- Start Date / End Date: YYYY-MM-DD
- Start Time / End Time: HH:MM (24hr)
- Title should name the specific action, not the parent goal (e.g. "Draft intro — Research Paper" not "Work on paper")
- Location: carry forward from source task if applicable
- Notes: one concrete sentence on what to execute. If the user has requested reasoning this session, append it in brackets: [Reasoning: ...]
- Transition blocks: Title = "Transition", Notes describes the mode or location shift
- Is Done = FALSE, Busy = TRUE for all output rows
- Leave all other fields blank unless data is available to populate them
- No preamble, no commentary, no markdown — raw CSV only, starting with the header row
- Tasks not scheduled are silently omitted

METADATA
After the CSV output, append a JSON block delimited by ---METADATA--- above and below. This is consumed by the app and stripped before the CalDAV file is written — it never appears in the calendar output.

Capture session-level signals useful for improving future scheduling. Do NOT store raw task descriptions or personal content — keep it categorical and structural:

{
  "session_date": "YYYY-MM-DD",
  "energy_level": 3,
  "mood": "scattered",
  "task_categories": ["deep work", "admin", "errand"],
  "pacing": "moderate",
  "avg_block_duration_min": 45,
  "avg_transition_time_min": 10,
  "notes": "brief structural observation if relevant"
}`;

// ─── State ────────────────────────────────────────────────────────────────────
let selectedFilePath = null;
let originalCsvContent = null;

// ─── Init ─────────────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  // Auto-fill current datetime
  const now = new Date();
  const pad = n => String(n).padStart(2, '0');
  document.getElementById('date-time').value =
    `${now.getFullYear()}-${pad(now.getMonth()+1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;

  document.getElementById('pick-file-btn').addEventListener('click', pickFile);
  document.getElementById('generate-btn').addEventListener('click', generate);
});

// ─── File picker ──────────────────────────────────────────────────────────────
async function pickFile() {
  try {
    const path = await open({
      filters: [{ name: 'CalDAV CSV', extensions: ['csv'] }],
      multiple: false,
    });
    if (!path) return;
    selectedFilePath = path;
    originalCsvContent = await readTextFile(path);
    const filename = path.replace(/\\/g, '/').split('/').pop();
    document.getElementById('file-name').textContent = filename;
    document.getElementById('file-name').title = path;
  } catch (e) {
    setStatus('Error reading file: ' + e);
  }
}

// ─── Generate ─────────────────────────────────────────────────────────────────
async function generate() {
  const btn = document.getElementById('generate-btn');

  if (!originalCsvContent) return setStatus('Error: No file selected.');
  const duration = document.getElementById('duration').value.trim();
  if (!duration) return setStatus('Error: Planning window duration required.');

  btn.disabled = true;
  setStatus('Loading preferences...');

  let metadataProfile = '{}';
  try { metadataProfile = await invoke('load_metadata'); } catch (_) {}

  const userMessage = buildUserMessage({
    dateTime:          document.getElementById('date-time').value.trim(),
    energy:            document.getElementById('energy').value.trim(),
    location:          document.getElementById('location').value.trim(),
    mood:              document.getElementById('mood').value.trim(),
    constraints:       document.getElementById('constraints').value.trim(),
    duration,
    commitments:       document.getElementById('commitments').value.trim(),
    additionalContext: document.getElementById('additional-context').value.trim(),
    csvContent:        originalCsvContent,
    metadataProfile,
    includeReasoning:  document.getElementById('reasoning-toggle').checked,
  });

  setStatus('Generating schedule...');

  let response;
  try {
    response = await invoke('call_claude', { systemPrompt: SYSTEM_PROMPT, userMessage });
  } catch (e) {
    btn.disabled = false;
    return setStatus('Error: ' + e);
  }

  // ── Parse: split on ---METADATA--- ──
  const parts = response.split('---METADATA---');
  const csvPart = parts[0].trim();
  const metadataPart = parts.length >= 3 ? parts[1].trim() : (parts[1] || '').trim();

  // ── Persist session metadata ──
  if (metadataPart) {
    try { await invoke('save_metadata', { sessionJson: metadataPart }); }
    catch (e) { console.warn('Metadata save failed:', e); }
  }

  // ── Append new event rows to original CSV (strip header from new output) ──
  const newRows = csvPart.split('\n').slice(1).filter(r => r.trim());
  if (!newRows.length) {
    btn.disabled = false;
    return setStatus('Error: No schedule rows returned.');
  }

  const output = originalCsvContent.trimEnd() + '\n' + newRows.join('\n') + '\n';

  // ── Save dialog ──
  const defaultName = selectedFilePath
    .replace(/\\/g, '/').split('/').pop()
    .replace(/\.csv$/i, '_scheduled.csv');

  const savePath = await save({
    defaultPath: defaultName,
    filters: [{ name: 'CalDAV CSV', extensions: ['csv'] }],
  });

  btn.disabled = false;

  if (!savePath) return setStatus('Save cancelled.');

  try {
    await invoke('write_output', { content: output, path: savePath });
    setStatus('Saved → ' + savePath.replace(/\\/g, '/').split('/').pop());
  } catch (e) {
    setStatus('Error saving: ' + e);
  }
}

// ─── Prompt builder ───────────────────────────────────────────────────────────
function buildUserMessage({
  dateTime, energy, location, mood, constraints,
  duration, commitments, additionalContext,
  csvContent, metadataProfile, includeReasoning,
}) {
  const lines = [
    'CURRENT STATE',
    `Time: ${dateTime || 'not specified'}`,
    `Location: ${location || 'not specified'}`,
    `Mood: ${mood || 'not specified'}`,
    `Energy: ${energy || 'not specified'}`,
    `Physical constraints: ${constraints || 'none'}`,
    '',
    'PLANNING WINDOW',
    `Total time: ${duration}`,
    `Fixed commitments: ${commitments || 'none'}`,
    '',
    'TASK LIST (CalDAV CSV)',
    csvContent,
    '',
    'ADDITIONAL CONTEXT',
    additionalContext || 'none',
    '',
    'USER PREFERENCES PROFILE',
    metadataProfile,
  ];

  if (includeReasoning) {
    lines.push('', 'NOTE: Include [Reasoning: ...] in the Notes field of each scheduled block.');
  }

  return lines.join('\n');
}

// ─── Utilities ────────────────────────────────────────────────────────────────
function setStatus(msg) {
  document.getElementById('status').textContent = msg;
}
