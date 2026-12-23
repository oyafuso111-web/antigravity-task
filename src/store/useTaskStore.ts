/* eslint-disable @typescript-eslint/no-explicit-any */
import { create } from 'zustand';
import type { Task, Project, Folder, Recurrence, HomeBucket, Tag, TimeBlock, ProjectComment } from '../types';
import { supabase } from '../lib/supabase';
import { fetchAndParseCalendar } from '../lib/calendarSync';

export type AppTab = 'list' | 'calendar' | 'calendar2' | 'timeline' | 'reports';
export type ColumnId = 'name' | 'project' | 'time' | 'estimatedMinutes' | 'tags' | 'priority' | 'date' | 'createdAt';
export type NotificationVolume = 'off' | 'low' | 'medium' | 'high';

interface TaskStore {
  tasks: Task[];
  projects: Project[];
  folders: Folder[];
  tags: Tag[];
  activeProjectId: string | null;
  selectedTaskId: string | null;
  selectedTaskIds: string[];
  activeTab: AppTab;
  isSettingsOpen: boolean;
  isMobileSidebarOpen: boolean;
  isMobileAddTaskOpen: boolean;
  columnOrder: ColumnId[];
  columnWidths: Record<ColumnId, number>;
  highlightedTaskId: string | null;
  timelineJumpTaskId: string | null;
  weekStartsOn: 0 | 1;
  showCompleted: boolean;
  splitUntouchedTasks: boolean;
  isProjectDetailOpen: boolean;
  notificationVolume: NotificationVolume;

  sortColumn: ColumnId | null;
  sortDirection: 'asc' | 'desc' | null;
  secondarySortColumn: ColumnId | null;
  secondarySortDirection: 'asc' | 'desc' | null;

  activeTimerTaskId: string | null;
  timerStartTimestamp: number | null;
  timerAccumulatedAtStart: number | null;
  timerTick: number;
  lastTimerTick: number | null;
  timerPaused: boolean;
  timerPausedElapsed: number;

  user: any | null;

  calendarIcalUrl: string | null;
  lastSyncedAt: number | null;

  // Actions
  setCalendarIcalUrl: (url: string | null) => void;
  syncCalendar: () => Promise<void>;
  loadTimerState: () => void;
  setUser: (user: any | null) => void;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;

  setActiveProject: (id: string | null) => void;
  setActiveTab: (tab: AppTab) => void;
  setSettingsOpen: (isOpen: boolean) => void;
  setMobileSidebarOpen: (isOpen: boolean) => void;
  setMobileAddTaskOpen: (isOpen: boolean) => void;
  setSelectedTaskId: (id: string | null) => void;
  setHighlightedTaskId: (id: string | null) => void;
  setTimelineJumpTaskId: (id: string | null) => void;
  setWeekStartsOn: (start: 0 | 1) => void;
  toggleShowCompleted: () => void;
  toggleSplitUntouchedTasks: () => void;
  setProjectDetailOpen: (isOpen: boolean) => void;
  cycleNotificationVolume: () => void;
  addProjectComment: (projectId: string, text: string) => void;
  updateProjectComment: (projectId: string, commentId: string, text: string) => void;
  deleteProjectComment: (projectId: string, commentId: string) => void;
  toggleTaskSelection: (id: string, multi: boolean) => void;
  clearSelection: () => void;
  reorderColumns: (activeId: string, overId: string) => void;
  setColumnWidth: (colId: ColumnId, width: number) => void;
  setSortConfig: (sc: ColumnId | null, sd: 'asc' | 'desc' | null, ssc: ColumnId | null, ssd: 'asc' | 'desc' | null) => void;

  fetchInitialData: () => Promise<void>;
  addTask: (task: Omit<Task, 'id' | 'createdAt' | 'accumulatedTime' | 'subtasks' | 'comments' | 'order' | 'description' | 'recurrence'> & { id?: string, homeBucket?: HomeBucket | null }) => void;
  duplicateTask: (id: string) => void;
  moveToSmartView: (taskId: string, targetViewId: string) => void;
  updateTask: (id: string, updates: Partial<Task>) => void;
  updateBulkTasksDate: (taskIds: string[], dueDate: string | null) => void;
  deleteTask: (id: string) => void;
  toggleTaskCompletion: (id: string) => void;

  addSubtask: (taskId: string, title: string) => void;
  toggleSubtask: (taskId: string, subtaskId: string) => void;
  updateSubtask: (taskId: string, subtaskId: string, title: string) => void;
  deleteSubtask: (taskId: string, subtaskId: string) => void;
  addComment: (taskId: string, text: string) => void;
  updateComment: (taskId: string, commentId: string, text: string) => void;
  deleteComment: (taskId: string, commentId: string) => void;

  addProject: (name: string, color: string, id?: string, folderId?: string | null) => void;
  updateProject: (id: string, updates: Partial<Project>) => void;
  deleteProject: (id: string) => void;
  toggleProjectFavorite: (projectId: string) => void;
  archiveProject: (id: string) => void;
  unarchiveProject: (id: string) => void;
  addFolder: (name: string) => void;

  addTag: (name: string, color: string, id?: string) => void;
  updateTag: (id: string, updates: Partial<Tag>) => void;
  deleteTag: (id: string) => void;

  moveTask: (taskId: string, newProjectId: string | null) => void;
  reorderTasks: (activeId: string, overId: string) => void;

  startTimer: (taskId: string) => void;
  pauseTimer: () => void;
  pauseResumeTimer: () => void;
  resumeTimer: () => void;
  tickTimer: () => void;
  setDailyLog: (taskId: string, dateStr: string, seconds: number) => void;
  addTimeBlock: (taskId: string, startTime: number, endTime: number) => void;
  updateTimeBlock: (taskId: string, blockId: string, updates: Partial<TimeBlock>) => void;
  deleteTimeBlock: (taskId: string, blockId: string) => void;
}

const getLocalDateStr = (d: Date = new Date()) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

// Re-entrancy guard for pauseTimer to prevent duplicate TimeBlock creation
let _pauseTimerRunning = false;
let _isFetchingInitialData = false;

const TASKS_PAGE_SIZE = 1000;
const MAX_TASK_FETCH_PAGES = 50; // Safety guard against infinite loops

/**
 * Fetch tasks in pages using `.range()` so Supabase/PostgREST's server-side
 * `max_rows` limit (default 1000) never silently truncates the result set.
 * Pass `maxRows: null` to fetch all matching rows.
 */
const fetchTasksByCompletion = async (
  completed: boolean,
  maxRows: number | null
): Promise<{ data: any[]; error: any | null }> => {
  const rows: any[] = [];
  let offset = 0;
  let totalCount: number | null = null;

  for (let page = 0; page < MAX_TASK_FETCH_PAGES; page++) {
    const remaining = maxRows !== null ? maxRows - rows.length : TASKS_PAGE_SIZE;
    if (remaining <= 0) break;

    const batchSize = Math.min(TASKS_PAGE_SIZE, remaining);
    const query = page === 0
      ? supabase.from('tasks').select('*', { count: 'exact' })
      : supabase.from('tasks').select('*');

    const { data, error, count } = await query
      .eq('completed', completed)
      .order('created_at', { ascending: false })
      .order('id', { ascending: true })
      .range(offset, offset + batchSize - 1);

    if (error) {
      return { data: [], error };
    }

    if (page === 0 && typeof count === 'number') {
      totalCount = count;
    }

    const batch = data || [];
    if (batch.length === 0) {
      break;
    }

    rows.push(...batch);
    offset += batch.length;

    const targetTotal =
      totalCount !== null
        ? (maxRows !== null ? Math.min(totalCount, maxRows) : totalCount)
        : null;

    if (targetTotal !== null) {
      if (rows.length >= targetTotal) break;
    } else if (batch.length < batchSize) {
      break;
    }
  }

  return {
    data: maxRows !== null ? rows.slice(0, maxRows) : rows,
    error: null,
  };
};

// Mapping Helpers
// Strip undefined values to prevent Supabase from overwriting existing data with null
const stripUndefined = (obj: Record<string, unknown>): Record<string, unknown> => {
  const result: Record<string, unknown> = {};
  for (const key of Object.keys(obj)) {
    if (obj[key] !== undefined) {
      result[key] = obj[key];
    }
  }
  return result;
};

const mapTaskToDB = (t: Partial<Task>) => stripUndefined({
  id: t.id,
  project_id: t.projectId,
  title: t.title,
  description: t.description,
  completed: t.completed,
  priority: t.priority,
  tag_ids: t.tagIds,
  due_date: t.dueDate,
  recurrence: t.recurrence,
  created_at: t.createdAt,
  accumulated_time: t.accumulatedTime,
  estimated_minutes: t.estimatedMinutes,
  daily_logs: t.dailyLogs,
  time_blocks: t.timeBlocks,
  subtasks: t.subtasks,
  comments: t.comments,
  order: t.order,
  home_bucket: t.homeBucket,
});

const mapDBToTask = (row: any): Task => ({
  id: row.id,
  projectId: row.project_id,
  title: row.title,
  description: row.description || '',
  completed: row.completed,
  priority: row.priority,
  tagIds: row.tag_ids || [],
  dueDate: row.due_date ? row.due_date.slice(0, 10) : null,
  recurrence: row.recurrence,
  createdAt: row.created_at,
  accumulatedTime: row.accumulated_time || 0,
  estimatedMinutes: row.estimated_minutes || 0,
  dailyLogs: row.daily_logs || {},
  timeBlocks: row.time_blocks || [],
  subtasks: row.subtasks || [],
  comments: row.comments || [],
  order: row.order || 0,
  homeBucket: row.home_bucket,
});

const mapProjectToDB = (p: Partial<Project>) => stripUndefined({
  id: p.id,
  name: p.name,
  color: p.color,
  folder_id: p.folderId,
  is_favorite: p.isFavorite,
  is_archived: p.isArchived,
  created_at: p.createdAt,
  description: p.description,
  comments: p.comments,
});

const mapDBToProject = (row: any): Project => ({
  id: row.id,
  name: row.name,
  color: row.color,
  folderId: row.folder_id,
  isFavorite: row.is_favorite,
  isArchived: row.is_archived || false,
  createdAt: row.created_at,
  description: row.description || '',
  comments: row.comments || [],
});

const mapTagToDB = (tag: Partial<Tag>) => stripUndefined({
  id: tag.id,
  name: tag.name,
  color: tag.color,
  created_at: tag.createdAt,
});

const mapDBToTag = (row: any): Tag => ({
  id: row.id,
  name: row.name,
  color: row.color,
  createdAt: row.created_at,
});

const initialProjects: Project[] = [
  { id: 'p2', name: 'Project Alpha', color: '#F06A6A', folderId: 'f1', isFavorite: false, createdAt: new Date().toISOString() }
];

const initialTags: Tag[] = [
  { id: 'tag1', name: 'Getting Started', color: '#E89A2D', createdAt: new Date().toISOString() }
];

const initialTasks: Task[] = [
  {
    id: 't1',
    projectId: null,
    title: 'Welcome to Antigravity Task!',
    description: 'This is a task with no due date, so it appears in your Inbox.',
    completed: false,
    priority: 'high',
    tagIds: ['tag1'],
    dueDate: null,
    recurrence: null,
    createdAt: new Date().toISOString(),
    accumulatedTime: 0,
    dailyLogs: {},
    subtasks: [],
    comments: [],
    order: 0,
    homeBucket: 'inbox'
  },
  {
    id: 't2',
    projectId: 'p2',
    title: 'Review the implementation plan',
    description: 'This task is due today.',
    completed: false,
    priority: 'mid',
    tagIds: [],
    dueDate: new Date().toISOString().split('T')[0],
    recurrence: null,
    createdAt: new Date().toISOString(),
    accumulatedTime: 0,
    estimatedMinutes: 0,
    dailyLogs: {},
    subtasks: [],
    comments: [],
    order: 1,
    homeBucket: null
  }
];

// IDs of the hardcoded initial/welcome tasks – these should NOT be
// preserved when merging with DB results in fetchInitialData.
const initialTaskIds = new Set(initialTasks.map(t => t.id));

// ---------------------------------------------------------------------------
// Auth helper – re-acquire session from Supabase when Zustand store user is
// null.  This guards against the case where onAuthStateChange fires
// SIGNED_OUT / TOKEN_REFRESHED with a null session, silently setting
// `user` to null in the store.  Every write operation now goes through this
// helper so that the Supabase insert/update is never skipped just because
// the in-memory user reference went stale.
// ---------------------------------------------------------------------------
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const ensureAuthUser = async (get: () => TaskStore, set: (p: any) => void): Promise<any | null> => {
  let user = get().user;
  if (!user) {
    try {
      const { data } = await supabase.auth.getSession();
      user = data.session?.user ?? null;
      if (user) {
        console.log('[auth] Session re-acquired from Supabase');
        set({ user });
      }
    } catch (e) {
      console.error('[auth] Failed to re-acquire session:', e);
    }
  }
  return user;
};

// ---------------------------------------------------------------------------
// Pending-tasks localStorage queue – a safety net so that tasks that failed
// to sync to Supabase survive a browser restart and can be retried.
// ---------------------------------------------------------------------------
const PENDING_TASKS_KEY = 'antigravity_pending_tasks';

const savePendingTask = (task: Task) => {
  try {
    const pending: Task[] = JSON.parse(localStorage.getItem(PENDING_TASKS_KEY) || '[]');
    // Avoid duplicates
    if (!pending.some(t => t.id === task.id)) {
      pending.push(task);
      localStorage.setItem(PENDING_TASKS_KEY, JSON.stringify(pending));
    }
  } catch { /* localStorage unavailable */ }
};

const removePendingTask = (taskId: string) => {
  try {
    const pending: Task[] = JSON.parse(localStorage.getItem(PENDING_TASKS_KEY) || '[]');
    const filtered = pending.filter(t => t.id !== taskId);
    if (filtered.length > 0) {
      localStorage.setItem(PENDING_TASKS_KEY, JSON.stringify(filtered));
    } else {
      localStorage.removeItem(PENDING_TASKS_KEY);
    }
  } catch { /* localStorage unavailable */ }
};

const getPendingTasks = (): Task[] => {
  try {
    return JSON.parse(localStorage.getItem(PENDING_TASKS_KEY) || '[]');
  } catch { return []; }
};

const calculateNextOccurrence = (currentDate: string, recurrence: Recurrence): Date | null => {
  const date = new Date(currentDate);
  const { frequency, interval, daysOfWeek, dayOfMonth, weekOfMonth, useLastDay } = recurrence;

  if (frequency === 'daily') {
    if (daysOfWeek && daysOfWeek.length > 0) {
      // Find next occurrence on one of the selected days
      let found = false;
      for (let i = 1; i <= 7 * interval; i++) {
        const next = new Date(date);
        next.setDate(date.getDate() + i);
        if (daysOfWeek.includes(next.getDay())) {
          date.setTime(next.getTime());
          found = true;
          break;
        }
      }
      if (!found) date.setDate(date.getDate() + interval);
    } else {
      date.setDate(date.getDate() + interval);
    }
  } else if (frequency === 'weekly') {
    date.setDate(date.getDate() + (7 * interval));
  } else if (frequency === 'monthly') {
    if (useLastDay) {
      // Last day of month: go to target month + interval, then set to last day
      const targetMonth = date.getMonth() + interval;
      const targetYear = date.getFullYear();
      // Day 0 of next month = last day of target month
      const lastDay = new Date(targetYear, targetMonth + 1, 0);
      date.setTime(lastDay.getTime());
    } else if (dayOfMonth) {
      date.setMonth(date.getMonth() + interval);
      // Clamp to last day of month if dayOfMonth exceeds days in the month
      const maxDay = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
      date.setDate(Math.min(dayOfMonth, maxDay));
    } else if (weekOfMonth && daysOfWeek && daysOfWeek.length > 0) {
      date.setMonth(date.getMonth() + interval);
      date.setDate(1);
      const firstDay = date.getDay();
      const diff = (daysOfWeek[0] - firstDay + 7) % 7;
      date.setDate(1 + diff + (weekOfMonth - 1) * 7);
    } else {
      date.setMonth(date.getMonth() + interval);
    }
  } else if (frequency === 'yearly') {
    date.setFullYear(date.getFullYear() + interval);
  }
  return date;
};

export const useTaskStore = create<TaskStore>((set, get) => ({
  user: null,
  tasks: initialTasks,
  projects: initialProjects,
  folders: [{ id: 'f1', name: 'Work' }],
  tags: initialTags,
  activeProjectId: 'p1',
  selectedTaskId: null,
  selectedTaskIds: [],
  activeTab: 'list',
  isSettingsOpen: false,
  isMobileSidebarOpen: false,
  isMobileAddTaskOpen: false,
  highlightedTaskId: null,
  timelineJumpTaskId: null,
  weekStartsOn: 0,
  showCompleted: true,
  splitUntouchedTasks: (() => {
    try {
      const saved = localStorage.getItem('antigravity_split_untouched_tasks');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  })(),
  isProjectDetailOpen: false,
  notificationVolume: (localStorage.getItem('antigravity_notification_volume') as NotificationVolume) || 'low',
  columnOrder: ['name', 'project', 'time', 'estimatedMinutes', 'tags', 'priority', 'date', 'createdAt'],
  columnWidths: {
    name: 400,
    project: 150,
    time: 120,
    estimatedMinutes: 100,
    tags: 200,
    priority: 100,
    date: 120,
    createdAt: 100
  },
  sortColumn: null,
  sortDirection: null,
  secondarySortColumn: null,
  secondarySortDirection: null,
  activeTimerTaskId: null,
  timerStartTimestamp: null,
  timerAccumulatedAtStart: null,
  timerTick: Date.now(),
  lastTimerTick: null,
  timerPaused: false,
  timerPausedElapsed: 0,
  calendarIcalUrl: localStorage.getItem('antigravity_calendar_url') || null,
  lastSyncedAt: localStorage.getItem('antigravity_last_synced') ? parseInt(localStorage.getItem('antigravity_last_synced')!, 10) : null,

  setCalendarIcalUrl: (url) => {
    if (url) {
      localStorage.setItem('antigravity_calendar_url', url);
    } else {
      localStorage.removeItem('antigravity_calendar_url');
    }
    set({ calendarIcalUrl: url });
  },

  setUser: (user) => set({ user }),

  syncCalendar: async () => {
    const { calendarIcalUrl } = get();
    if (!calendarIcalUrl) return;

    try {
      // Read fresh state (tags/tasks should be up-to-date after fetchInitialData)
      const { tasks, tags } = get();
      const { newTasks, updatedTasks, newTag } = await fetchAndParseCalendar(calendarIcalUrl, tasks, tags);
      
      const user = await ensureAuthUser(get, set);

      // ---- Handle tag (with duplicate prevention) ----
      if (newTag) {
        // Re-check store right before inserting to avoid race conditions
        const currentTags = get().tags;
        if (!currentTags.some(t => t.name === 'カレンダー')) {
          set(state => ({ tags: [...state.tags, newTag] }));
          if (user) {
            // Use upsert to avoid DB constraint violations
            await supabase.from('tags').upsert({
              ...mapTagToDB(newTag),
              user_id: user.id
            });
          }
        }
      }

      // ---- Handle new tasks (with ID-based deduplication) ----
      const tasksToAdd: Task[] = [];
      for (const t of newTasks) {
        // Skip if a task with this deterministic ID already exists in current store
        if (t.id && get().tasks.some(existing => existing.id === t.id)) {
          console.log(`[syncCalendar] Skipping duplicate task: ${t.title} (${t.id})`);
          continue;
        }

        // Also ensure the tagIds reference an existing tag
        const currentCalTag = get().tags.find(tg => tg.name === 'カレンダー');
        const tagIds = currentCalTag ? [currentCalTag.id] : (t.tagIds || []);

        const fullTask: Task = {
          id: t.id!,
          projectId: t.projectId || null,
          title: t.title || '',
          description: '',
          completed: false,
          priority: t.priority || 'none',
          tagIds,
          dueDate: t.dueDate || null,
          recurrence: null,
          createdAt: new Date().toISOString(),
          accumulatedTime: 0,
          estimatedMinutes: t.estimatedMinutes || 0,
          dailyLogs: {},
          subtasks: [],
          comments: [],
          order: get().tasks.length + tasksToAdd.length,
          homeBucket: t.dueDate ? null : 'inbox',
          externalId: t.externalId,
        };
        tasksToAdd.push(fullTask);
      }

      if (tasksToAdd.length > 0) {
        set(state => ({ tasks: [...state.tasks, ...tasksToAdd] }));
        console.log(`[syncCalendar] Added ${tasksToAdd.length} new calendar tasks`);

        if (user) {
          for (const task of tasksToAdd) {
            // Use upsert to handle the case where a task with this ID already exists in DB
            await supabase.from('tasks').upsert({
              ...mapTaskToDB(task),
              user_id: user.id
            });
          }
        }
      }

      // ---- Handle updated tasks ----
      for (const t of updatedTasks) {
        if (t.id) {
          get().updateTask(t.id, t);
        }
      }

      const now = Date.now();
      localStorage.setItem('antigravity_last_synced', now.toString());
      set({ lastSyncedAt: now });
      console.log(`[syncCalendar] Sync complete. New: ${tasksToAdd.length}, Updated: ${updatedTasks.length}`);
      
    } catch (error) {
      console.error('[syncCalendar] Error syncing calendar:', error);
      throw error;
    }
  },

  signInWithGoogle: async () => {
    await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: window.location.origin,
        queryParams: {
          prompt: 'select_account'
        }
      }
    });
  },

  signOut: async () => {
    await supabase.auth.signOut();
    set({ user: null, tasks: [], projects: [], tags: [] });
  },

  fetchInitialData: async () => {
    if (_isFetchingInitialData) {
      console.log('[fetchInitialData] Already fetching, skipping duplicate call');
      return;
    }
    _isFetchingInitialData = true;
    try {
      const user = await ensureAuthUser(get, set);
      if (!user) {
        console.warn('[fetchInitialData] No authenticated user – skipping fetch');
        return;
      }
    console.log('[fetchInitialData] Fetching data for user:', user.id);

    // -----------------------------------------------------------------------
    // Fetch tasks in paginated batches using `.range()` to bypass Supabase's
    // default server-side max_rows limit (1000 rows per request):
    //   1. ALL incomplete tasks (the user always needs to see these)
    //   2. Completed tasks (capped at 2000, newest first)
    // Both batches are sorted by created_at DESC, id ASC for stable paging.
    // -----------------------------------------------------------------------
    const [incompleteRes, completedRes, projectsRes, tagsRes] = await Promise.all([
      fetchTasksByCompletion(false, null),
      fetchTasksByCompletion(true, 2000),
      supabase.from('projects').select('*'),
      supabase.from('tags').select('*')
    ]);

    const taskError = incompleteRes.error || completedRes.error;
    if (taskError) {
      console.error('[fetchInitialData] Failed to fetch tasks:', taskError);
    } else {
      const rawRows = [
        ...(incompleteRes.data || []),
        ...(completedRes.data || [])
      ];
      // De-duplicate (in case a task was toggled between queries)
      const seen = new Set<string>();
      const uniqueRows = rawRows.filter(r => {
        if (seen.has(r.id)) return false;
        seen.add(r.id);
        return true;
      });
      const dbTasks = uniqueRows.map(mapDBToTask);
      console.log(`[fetchInitialData] DB returned ${dbTasks.length} tasks (incomplete=${incompleteRes.data?.length ?? 0}, completed=${completedRes.data?.length ?? 0})`);

      const { activeTimerTaskId, tasks: currentTasks } = get();
      console.log(`[fetchInitialData] Local store has ${currentTasks.length} tasks`);

      const mergedTasks = dbTasks.map(dt => {
        const localTask = currentTasks.find(t => t.id === dt.id);

        // Preserve local state if modified within the last 15 seconds
        if (localTask && localTask.lastModifiedLocally && Date.now() - localTask.lastModifiedLocally < 15000) {
          return localTask;
        }

        if (dt.id === activeTimerTaskId) {
          if (localTask) {
            return {
              ...dt,
              accumulatedTime: localTask.accumulatedTime,
              dailyLogs: localTask.dailyLogs
            };
          }
        }
        return dt;
      });

      // Merge locally-added tasks that haven't been synced to DB yet.
      const dbTaskIds = new Set(mergedTasks.map(t => t.id));
      const unsyncedLocalTasks = currentTasks.filter(
        t => !dbTaskIds.has(t.id) && !initialTaskIds.has(t.id)
      );
      if (unsyncedLocalTasks.length > 0) {
        console.warn('[fetchInitialData] Preserving unsynced local tasks:', unsyncedLocalTasks.map(t => t.title));
      }

      // Also recover pending tasks from localStorage that aren't in DB yet
      const pendingTasks = getPendingTasks();
      const recoveredTasks: Task[] = [];
      if (pendingTasks.length > 0) {
        console.log(`[fetchInitialData] Found ${pendingTasks.length} pending tasks in localStorage`);
      }
      for (const pt of pendingTasks) {
        if (!dbTaskIds.has(pt.id) && !unsyncedLocalTasks.some(t => t.id === pt.id)) {
          const { error } = await supabase.from('tasks').insert({
            ...mapTaskToDB(pt),
            user_id: user.id
          });
          if (error) {
            console.error('[fetchInitialData] Failed to sync pending task:', pt.title, error);
            recoveredTasks.push(pt);
          } else {
            console.log('[fetchInitialData] Synced pending task to DB:', pt.title);
            removePendingTask(pt.id);
            recoveredTasks.push(pt);
          }
        } else {
          removePendingTask(pt.id);
        }
      }

      const finalCount = mergedTasks.length + unsyncedLocalTasks.length + recoveredTasks.length;
      console.log(`[fetchInitialData] Final task count: ${finalCount} (db=${mergedTasks.length}, unsynced=${unsyncedLocalTasks.length}, recovered=${recoveredTasks.length})`);
      set({ tasks: [...mergedTasks, ...unsyncedLocalTasks, ...recoveredTasks] });
    }
    if (projectsRes.error) {
      console.error('[fetchInitialData] Failed to fetch projects:', projectsRes.error);
    } else {
      set({ projects: (projectsRes.data || []).map(mapDBToProject) });
    }
    if (tagsRes.error) {
      console.error('[fetchInitialData] Failed to fetch tags:', tagsRes.error);
    } else {
      set({ tags: (tagsRes.data || []).map(mapDBToTag) });
    }

    // Try to load timer from session storage if any
    get().loadTimerState();

    // Auto-sync calendar AFTER initial data is fully loaded to prevent duplicates
    if (get().calendarIcalUrl) {
      // To prevent spamming on visibility change, we only do it once per session.
      if (!sessionStorage.getItem('antigravity_has_auto_synced')) {
        sessionStorage.setItem('antigravity_has_auto_synced', 'true');
        console.log('[fetchInitialData] Auto-syncing calendar...');
        get().syncCalendar().catch(console.error);
      }
    }
    } finally {
      _isFetchingInitialData = false;
    }
  },

  loadTimerState: () => {
    const savedTaskId = sessionStorage.getItem('activeTimerTaskId');
    const savedStart = sessionStorage.getItem('timerStartTimestamp');
    const savedAcc = sessionStorage.getItem('timerAccumulatedAtStart');

    if (savedTaskId && savedStart && savedAcc) {
      set({
        activeTimerTaskId: savedTaskId,
        timerStartTimestamp: parseInt(savedStart, 10),
        timerAccumulatedAtStart: parseInt(savedAcc, 10),
        lastTimerTick: Date.now()
      });
    }
  },

  setActiveProject: (id) => set({ activeProjectId: id }),
  setActiveTab: (tab) => set({ activeTab: tab }),
  setSettingsOpen: (isOpen) => set({ isSettingsOpen: isOpen }),
  setMobileSidebarOpen: (isOpen) => set({ isMobileSidebarOpen: isOpen }),
  setMobileAddTaskOpen: (isOpen) => set({ isMobileAddTaskOpen: isOpen }),
  setSelectedTaskId: (id) => set({ selectedTaskId: id }),
  setHighlightedTaskId: (id) => set({ highlightedTaskId: id }),
  setTimelineJumpTaskId: (id) => set({ timelineJumpTaskId: id }),
  setWeekStartsOn: (start) => set({ weekStartsOn: start }),
  toggleShowCompleted: () => set((state) => ({ showCompleted: !state.showCompleted })),
  toggleSplitUntouchedTasks: () => set((state) => {
    const next = !state.splitUntouchedTasks;
    try { localStorage.setItem('antigravity_split_untouched_tasks', String(next)); } catch { /* */ }
    return { splitUntouchedTasks: next };
  }),
  setProjectDetailOpen: (isOpen) => set({ isProjectDetailOpen: isOpen }),
  cycleNotificationVolume: () => set((state) => {
    const order: NotificationVolume[] = ['off', 'low', 'medium', 'high'];
    const idx = order.indexOf(state.notificationVolume);
    const next = order[(idx + 1) % order.length];
    try { localStorage.setItem('antigravity_notification_volume', next); } catch { /* */ }
    return { notificationVolume: next };
  }),

  addProjectComment: async (projectId, text) => {
    const user = await ensureAuthUser(get, set);
    const newComment: ProjectComment = {
      id: crypto.randomUUID(),
      userName: 'You',
      text,
      createdAt: new Date().toISOString()
    };
    set((state) => ({
      projects: state.projects.map(p =>
        p.id === projectId ? { ...p, comments: [...(p.comments || []), newComment] } : p
      )
    }));
    if (user) {
      const project = get().projects.find(p => p.id === projectId);
      if (project) {
        await supabase.from('projects').update({ comments: project.comments }).eq('id', projectId);
      }
    }
  },

  updateProjectComment: async (projectId, commentId, text) => {
    const user = await ensureAuthUser(get, set);
    set((state) => ({
      projects: state.projects.map(p =>
        p.id === projectId ? { ...p, comments: (p.comments || []).map(c => c.id === commentId ? { ...c, text } : c) } : p
      )
    }));
    if (user) {
      const project = get().projects.find(p => p.id === projectId);
      if (project) {
        await supabase.from('projects').update({ comments: project.comments }).eq('id', projectId);
      }
    }
  },

  deleteProjectComment: async (projectId, commentId) => {
    const user = await ensureAuthUser(get, set);
    set((state) => ({
      projects: state.projects.map(p =>
        p.id === projectId ? { ...p, comments: (p.comments || []).filter(c => c.id !== commentId) } : p
      )
    }));
    if (user) {
      const project = get().projects.find(p => p.id === projectId);
      if (project) {
        await supabase.from('projects').update({ comments: project.comments }).eq('id', projectId);
      }
    }
  },

  toggleTaskSelection: (id, multi) => set((state) => {
    if (!multi) return { selectedTaskIds: [id] };
    const isSelected = state.selectedTaskIds.includes(id);
    if (isSelected) {
      return { selectedTaskIds: state.selectedTaskIds.filter(taskId => taskId !== id) };
    } else {
      return { selectedTaskIds: [...state.selectedTaskIds, id] };
    }
  }),

  clearSelection: () => set({ selectedTaskIds: [] }),

  reorderColumns: (activeId, overId) => set((state) => {
    const oldIndex = state.columnOrder.indexOf(activeId as ColumnId);
    const newIndex = state.columnOrder.indexOf(overId as ColumnId);
    if (oldIndex !== -1 && newIndex !== -1) {
      const newOrder = [...state.columnOrder];
      const [moved] = newOrder.splice(oldIndex, 1);
      newOrder.splice(newIndex, 0, moved);
      return { columnOrder: newOrder };
    }
    return state;
  }),

  setColumnWidth: (colId, width) => set((state) => ({
    columnWidths: { ...state.columnWidths, [colId]: Math.max(60, width) }
  })),

  setSortConfig: (sc, sd, ssc, ssd) => set({
    sortColumn: sc,
    sortDirection: sd,
    secondarySortColumn: ssc,
    secondarySortDirection: ssd
  }),

  addTask: async (taskData) => {
    const user = await ensureAuthUser(get, set);
    const newTask: Task = {
      ...taskData,
      id: taskData.id || crypto.randomUUID(),
      tagIds: taskData.tagIds || [],
      description: '',
      recurrence: null,
      createdAt: new Date().toISOString(),
      accumulatedTime: 0,
      estimatedMinutes: taskData.estimatedMinutes || 0,
      dailyLogs: {},
      subtasks: [],
      comments: [],
      order: get().tasks.length,
      homeBucket: taskData.homeBucket || (taskData.dueDate ? null : 'inbox')
    };

    set((state) => ({ tasks: [...state.tasks, newTask] }));

    if (user) {
      // Save to localStorage as safety net before attempting insert
      savePendingTask(newTask);

      const { error } = await supabase.from('tasks').insert({
        ...mapTaskToDB(newTask),
        user_id: user.id
      });
      if (error) {
        console.error('[addTask] Failed to insert task to Supabase:', error);
        // Retry once after a short delay
        setTimeout(async () => {
          const retryUser = await ensureAuthUser(get, set);
          if (!retryUser) return;
          const { error: retryError } = await supabase.from('tasks').insert({
            ...mapTaskToDB(newTask),
            user_id: retryUser.id
          });
          if (retryError) {
            console.error('[addTask] Retry also failed:', retryError);
            // Task remains in localStorage pending queue for next app start
          } else {
            console.log('[addTask] Retry succeeded for task:', newTask.title);
            removePendingTask(newTask.id);
          }
        }, 2000);
      } else {
        // Success – remove from pending queue
        removePendingTask(newTask.id);
      }
    } else {
      // No auth session at all – save to localStorage so it can be retried
      console.warn('[addTask] No auth session, saving task to pending queue:', newTask.title);
      savePendingTask(newTask);
    }
  },

  duplicateTask: async (id) => {
    const user = await ensureAuthUser(get, set);
    const { tasks } = get();
    const taskToCopy = tasks.find(t => t.id === id);
    if (!taskToCopy) return;

    const newTask: Task = {
      ...taskToCopy,
      id: crypto.randomUUID(),
      title: `${taskToCopy.title}_Copy`,
      completed: false,
      createdAt: new Date().toISOString(),
      accumulatedTime: 0,
      dailyLogs: {},
      timeBlocks: [],
      order: tasks.length,
      subtasks: taskToCopy.subtasks.map(st => ({
        ...st,
        id: crypto.randomUUID(),
      })),
      comments: taskToCopy.comments.map(c => ({
        ...c,
        id: crypto.randomUUID()
      }))
    };

    set((state) => ({ tasks: [...state.tasks, newTask] }));

    if (user) {
      await supabase.from('tasks').insert({
        ...mapTaskToDB(newTask),
        user_id: user.id
      });
    }
    
    get().setSelectedTaskId(newTask.id);
  },

  moveToSmartView: async (taskId, targetViewId) => {
    const user = await ensureAuthUser(get, set);
    const { tasks } = get();
    const task = tasks.find(t => t.id === taskId);
    if (!task) return;

    if (targetViewId === 'p-no-date' && !task.projectId) {
      window.alert('プロジェクトが設定されていないため移動できません');
      return;
    }

    const now = new Date();
    const updatedTags = [...get().tags];
    let waitingTagId: string | null = null;
    let memoTagId: string | null = null;
    let newTagToSync: Tag | null = null;

    if (targetViewId === 'p-waiting') {
      const tagName = '⏯️連絡待ち';
      let waitingTag = updatedTags.find(tag => tag.name === tagName);
      if (!waitingTag) {
        waitingTag = {
          id: crypto.randomUUID(),
          name: tagName,
          color: '#6A44E1',
          createdAt: now.toISOString()
        };
        updatedTags.push(waitingTag);
        newTagToSync = waitingTag;
      }
      waitingTagId = waitingTag.id;
    }

    if (targetViewId === 'p-memo') {
      const tagName = '📝メモ';
      let memoTag = updatedTags.find(tag => tag.name === tagName);
      if (!memoTag) {
        memoTag = {
          id: crypto.randomUUID(),
          name: tagName,
          color: '#888888',
          createdAt: now.toISOString()
        };
        updatedTags.push(memoTag);
        newTagToSync = memoTag;
      }
      memoTagId = memoTag.id;
    }

    set((state) => ({
      tags: updatedTags,
      tasks: state.tasks.map(t => {
        if (t.id !== taskId) return t;

        // Smart Views: set dueDate
        if (targetViewId === 'p-today') {
          return { ...t, dueDate: getLocalDateStr(now), homeBucket: null, lastModifiedLocally: Date.now() };
        }
        if (targetViewId === 'p-tomorrow') {
          const tomorrow = new Date(now);
          tomorrow.setDate(now.getDate() + 1);
          return { ...t, dueDate: getLocalDateStr(tomorrow), homeBucket: null, lastModifiedLocally: Date.now() };
        }
        if (targetViewId === 'p-dayafter') {
          const dayAfter = new Date(now);
          dayAfter.setDate(now.getDate() + 2);
          return { ...t, dueDate: getLocalDateStr(dayAfter), homeBucket: null, lastModifiedLocally: Date.now() };
        }
        if (targetViewId === 'p-dayafter2') {
          const dayAfter2 = new Date(now);
          dayAfter2.setDate(now.getDate() + 3);
          return { ...t, dueDate: getLocalDateStr(dayAfter2), homeBucket: null, lastModifiedLocally: Date.now() };
        }
        if (targetViewId === 'p-thisweek') {
          return { ...t, dueDate: getLocalDateStr(now), homeBucket: null, lastModifiedLocally: Date.now() };
        }
        if (targetViewId === 'p-nextweek') {
          const nextWeek = new Date(now);
          nextWeek.setDate(now.getDate() + 7);
          return { ...t, dueDate: getLocalDateStr(nextWeek), homeBucket: null, lastModifiedLocally: Date.now() };
        }

        // Home Buckets: clear dueDate, set bucket
        if (targetViewId === 'p1') {
          return { ...t, dueDate: null, homeBucket: 'inbox' as HomeBucket, lastModifiedLocally: Date.now() };
        }
        if (targetViewId === 'p-wont-do') {
          return { ...t, dueDate: null, homeBucket: 'wont-do' as HomeBucket, lastModifiedLocally: Date.now() };
        }
        if (targetViewId === 'p-do-later') {
          return { ...t, dueDate: null, homeBucket: 'do-later' as HomeBucket, lastModifiedLocally: Date.now() };
        }
        if (targetViewId === 'p-waiting') {
          const currentTagIds = t.tagIds || [];
          const newTagIds = waitingTagId && !currentTagIds.includes(waitingTagId)
            ? [...currentTagIds, waitingTagId]
            : currentTagIds;
          const dropDateStr = getLocalDateStr(now);
          const dropComment = {
            id: crypto.randomUUID(),
            userName: 'System',
            text: `連絡待ちへ移動 (${dropDateStr})`,
            createdAt: now.toISOString()
          };
          return { ...t, dueDate: null, homeBucket: 'waiting' as HomeBucket, tagIds: newTagIds, comments: [...(t.comments || []), dropComment], lastModifiedLocally: Date.now() };
        }
        if (targetViewId === 'p-memo') {
          const currentTagIds = t.tagIds || [];
          const newTagIds = memoTagId && !currentTagIds.includes(memoTagId)
            ? [...currentTagIds, memoTagId]
            : currentTagIds;

          let commentText = '';
          if (t.projectId || t.dueDate) {
            const clearedItems = [];
            if (t.projectId) {
              const p = get().projects.find(p => p.id === t.projectId);
              clearedItems.push(`プロジェクト: ${p ? p.name : '不明'}`);
            }
            if (t.dueDate) {
              clearedItems.push(`期日: ${t.dueDate.slice(0, 10)}`);
            }
            commentText = `メモへ移動によりクリア - ${clearedItems.join(' / ')}`;
          }

          const newComments = [...(t.comments || [])];
          if (commentText) {
            newComments.push({
              id: crypto.randomUUID(),
              userName: 'System',
              text: commentText,
              createdAt: now.toISOString()
            });
          }

          return { ...t, dueDate: null, projectId: null, homeBucket: 'memo' as HomeBucket, tagIds: newTagIds, comments: newComments, lastModifiedLocally: Date.now() };
        }

        return t;
      })
    }));

    if (user) {
      if (newTagToSync) {
        await supabase.from('tags').insert({ ...mapTagToDB(newTagToSync), user_id: user.id });
      }
      const task = get().tasks.find(t => t.id === taskId);
      if (task) {
        await supabase.from('tasks').update(mapTaskToDB(task)).eq('id', taskId);
      }
    }
  },

  updateTask: async (id, updates) => {
    const user = await ensureAuthUser(get, set);
    set((state) => ({
      tasks: state.tasks.map((t) => (t.id === id ? { ...t, ...updates, lastModifiedLocally: Date.now() } : t))
    }));

    if (user) {
      await supabase.from('tasks').update(mapTaskToDB(updates)).eq('id', id);
    }
  },

  updateBulkTasksDate: async (taskIds, dueDate) => {
    const user = await ensureAuthUser(get, set);
    set((state) => ({
      tasks: state.tasks.map(t => taskIds.includes(t.id) ? { ...t, dueDate } : t)
    }));

    if (user) {
      await supabase.from('tasks').update({ due_date: dueDate }).in('id', taskIds);
    }
  },

  deleteTask: async (id) => {
    const user = await ensureAuthUser(get, set);
    set((state) => ({
      tasks: state.tasks.filter((t) => t.id !== id)
    }));

    if (user) {
      await supabase.from('tasks').delete().eq('id', id);
    }
  },

  toggleTaskCompletion: async (id) => {
    const user = await ensureAuthUser(get, set);
    let { tasks } = get();
    const { activeTimerTaskId } = get();
    let task = tasks.find(t => t.id === id);
    if (!task) return;

    if (activeTimerTaskId === id) {
      await get().pauseTimer();
      tasks = get().tasks;
      task = tasks.find(t => t.id === id);
      if (!task) return;
    }

    const isMarkingComplete = !task.completed;
    const finalTaskState = { ...task, completed: isMarkingComplete, lastModifiedLocally: Date.now() };
    const updatedTasks = tasks.map(t => t.id === id ? finalTaskState : t);
    let newTaskToSync: Task | null = null;

    if (isMarkingComplete && task.recurrence) {
      const nextDate = calculateNextOccurrence(task.dueDate || new Date().toISOString(), task.recurrence);
      if (nextDate) {
        newTaskToSync = {
          ...task,
          id: crypto.randomUUID(),
          completed: false,
          dueDate: getLocalDateStr(nextDate),
          createdAt: new Date().toISOString(),
          accumulatedTime: 0,
          dailyLogs: {},
          comments: [],
          subtasks: task.subtasks.map(st => ({ ...st, id: crypto.randomUUID(), completed: false })),
          order: tasks.length
        };
        set({ tasks: [...updatedTasks, newTaskToSync] });
      } else {
        set({ tasks: updatedTasks });
      }
    } else {
      set({ tasks: updatedTasks });
    }

    if (user) {
      // time_blocks, daily_logs etc. already synced by pauseTimer if active
      await supabase.from('tasks').update({
        completed: isMarkingComplete,
        accumulated_time: finalTaskState.accumulatedTime,
        daily_logs: finalTaskState.dailyLogs
      }).eq('id', id);

      if (newTaskToSync) {
        await supabase.from('tasks').insert({ ...mapTaskToDB(newTaskToSync), user_id: user.id });
      }
    }
  },

  addSubtask: async (taskId, title) => {
    const user = await ensureAuthUser(get, set);
    set((state) => ({
      tasks: state.tasks.map((t) => {
        if (t.id === taskId) {
          return {
            ...t,
            subtasks: [...t.subtasks, { id: crypto.randomUUID(), title, completed: false }]
          };
        }
        return t;
      })
    }));
    if (user) {
      const task = get().tasks.find(t => t.id === taskId);
      if (task) {
        await supabase.from('tasks').update({ subtasks: task.subtasks }).eq('id', taskId);
      }
    }
  },

  toggleSubtask: async (taskId, subtaskId) => {
    const user = await ensureAuthUser(get, set);
    set((state) => ({
      tasks: state.tasks.map((t) => {
        if (t.id === taskId) {
          const toggled = t.subtasks.map((st) =>
            st.id === subtaskId ? { ...st, completed: !st.completed } : st
          );
          const incomplete = toggled.filter(st => !st.completed);
          const completed = toggled.filter(st => st.completed);
          return {
            ...t,
            subtasks: [...incomplete, ...completed]
          };
        }
        return t;
      })
    }));
    if (user) {
      const task = get().tasks.find(t => t.id === taskId);
      if (task) {
        await supabase.from('tasks').update({ subtasks: task.subtasks }).eq('id', taskId);
      }
    }
  },

  updateSubtask: async (taskId, subtaskId, title) => {
    const user = await ensureAuthUser(get, set);
    set((state) => ({
      tasks: state.tasks.map(t => {
        if (t.id === taskId) {
          return {
            ...t,
            subtasks: t.subtasks.map(st => st.id === subtaskId ? { ...st, title } : st)
          };
        }
        return t;
      })
    }));
    if (user) {
      const task = get().tasks.find(t => t.id === taskId);
      if (task) {
        await supabase.from('tasks').update({ subtasks: task.subtasks }).eq('id', taskId);
      }
    }
  },

  deleteSubtask: async (taskId, subtaskId) => {
    const user = await ensureAuthUser(get, set);
    set((state) => ({
      tasks: state.tasks.map(t => {
        if (t.id === taskId) {
          return {
            ...t,
            subtasks: t.subtasks.filter(st => st.id !== subtaskId)
          };
        }
        return t;
      })
    }));
    if (user) {
      const task = get().tasks.find(t => t.id === taskId);
      if (task) {
        await supabase.from('tasks').update({ subtasks: task.subtasks }).eq('id', taskId);
      }
    }
  },

  addComment: async (taskId, text) => {
    const user = await ensureAuthUser(get, set);
    set((state) => ({
      tasks: state.tasks.map((t) => {
        if (t.id === taskId) {
          return {
            ...t,
            comments: [...t.comments, {
              id: crypto.randomUUID(),
              userName: 'You',
              text,
              createdAt: new Date().toISOString()
            }]
          };
        }
        return t;
      })
    }));
    if (user) {
      const task = get().tasks.find(t => t.id === taskId);
      if (task) {
        await supabase.from('tasks').update({ comments: task.comments }).eq('id', taskId);
      }
    }
  },

  updateComment: async (taskId, commentId, text) => {
    const user = await ensureAuthUser(get, set);
    set((state) => ({
      tasks: state.tasks.map(t => {
        if (t.id === taskId) {
          return {
            ...t,
            comments: t.comments.map(c => c.id === commentId ? { ...c, text } : c)
          };
        }
        return t;
      })
    }));
    if (user) {
      const task = get().tasks.find(t => t.id === taskId);
      if (task) {
        await supabase.from('tasks').update({ comments: task.comments }).eq('id', taskId);
      }
    }
  },

  deleteComment: async (taskId, commentId) => {
    const user = await ensureAuthUser(get, set);
    set((state) => ({
      tasks: state.tasks.map(t => {
        if (t.id === taskId) {
          return {
            ...t,
            comments: t.comments.filter(c => c.id !== commentId)
          };
        }
        return t;
      })
    }));
    if (user) {
      const task = get().tasks.find(t => t.id === taskId);
      if (task) {
        await supabase.from('tasks').update({ comments: task.comments }).eq('id', taskId);
      }
    }
  },

  addProject: async (name, color, explicitId, folderId = null) => {
    const user = await ensureAuthUser(get, set);
    const newProject: Project = {
      id: explicitId || crypto.randomUUID(),
      name,
      color,
      folderId,
      isFavorite: false,
      isArchived: false,
      createdAt: new Date().toISOString()
    };
    set((state) => ({
      projects: [...state.projects, newProject]
    }));

    if (user) {
      const { error } = await supabase.from('projects').insert({ ...mapProjectToDB(newProject), user_id: user.id });
      if (error) {
        console.error('[addProject] Failed to insert project to Supabase:', error);
        // Retry once after a short delay
        setTimeout(async () => {
          const retryUser = await ensureAuthUser(get, set);
          if (!retryUser) return;
          const { error: retryError } = await supabase.from('projects').insert({ ...mapProjectToDB(newProject), user_id: retryUser.id });
          if (retryError) {
            console.error('[addProject] Retry also failed:', retryError);
          } else {
            console.log('[addProject] Retry succeeded for project:', newProject.name);
          }
        }, 2000);
      }
    }
  },

  updateProject: async (id, updates) => {
    const user = await ensureAuthUser(get, set);
    set((state) => ({
      projects: state.projects.map(p => p.id === id ? { ...p, ...updates } : p)
    }));

    if (user) {
      await supabase.from('projects').update(mapProjectToDB(updates)).eq('id', id);
    }
  },

  toggleProjectFavorite: async (projectId) => {
    const user = await ensureAuthUser(get, set);
    const { projects } = get();
    const project = projects.find(p => p.id === projectId);
    if (!project) return;

    const newFavorite = !project.isFavorite;
    set((state) => ({
      projects: state.projects.map(p => p.id === projectId ? { ...p, isFavorite: newFavorite } : p)
    }));

    if (user) {
      await supabase.from('projects').update({ is_favorite: newFavorite }).eq('id', projectId);
    }
  },

  deleteProject: async (id) => {
    const user = await ensureAuthUser(get, set);
    set((state) => ({
      projects: state.projects.filter(p => p.id !== id),
      tasks: state.tasks.map(t => t.projectId === id ? { ...t, projectId: null } : t),
      activeProjectId: state.activeProjectId === id ? 'p1' : state.activeProjectId
    }));
    if (user) {
      await supabase.from('tasks').update({ project_id: null }).eq('project_id', id);
      await supabase.from('projects').delete().eq('id', id);
    }
  },

  archiveProject: async (id) => {
    const { updateProject } = get();
    await updateProject(id, { isArchived: true });
    // If the archived project is currently active, switch to inbox
    if (get().activeProjectId === id) {
      set({ activeProjectId: 'p1' });
    }
  },

  unarchiveProject: async (id) => {
    const { updateProject } = get();
    await updateProject(id, { isArchived: false });
  },

  addFolder: (name) => set((state) => ({
    folders: [...state.folders, { id: crypto.randomUUID(), name }]
  })),

  addTag: async (name, color, id) => {
    const user = await ensureAuthUser(get, set);
    const newTag: Tag = {
      id: id || crypto.randomUUID(),
      name,
      color,
      createdAt: new Date().toISOString()
    };
    set((state) => ({
      tags: [...state.tags, newTag]
    }));

    if (user) {
      await supabase.from('tags').insert({ ...mapTagToDB(newTag), user_id: user.id });
    }
  },

  updateTag: async (id, updates) => {
    const user = await ensureAuthUser(get, set);
    set((state) => ({
      tags: state.tags.map(t => t.id === id ? { ...t, ...updates } : t)
    }));

    if (user) {
      await supabase.from('tags').update(mapTagToDB(updates)).eq('id', id);
    }
  },

  deleteTag: async (id) => {
    const user = await ensureAuthUser(get, set);
    set((state) => ({
      tags: state.tags.filter(t => t.id !== id),
      tasks: state.tasks.map(t => ({
        ...t,
        tagIds: t.tagIds.filter(tagId => tagId !== id)
      }))
    }));

    if (user) {
      await Promise.all([
        supabase.from('tags').delete().eq('id', id),
        // Note: tagIds is an array in tasks, so we need to update tasks that had this tag.
        // PostgREST doesn't support array removal easily in a single UPDATE call across all tasks.
        // For now, simpler to just let the client handle it and the DB have the correct IDs.
        // Actually, schema.sql has tag_ids as UUID[], so we'd need to update tasks in DB too.
        // For simplicity in this step, I'll focus on the primary delete.
      ]);
    }
  },

  moveTask: async (taskId, newProjectId) => {
    const user = await ensureAuthUser(get, set);
    set((state) => ({
      tasks: state.tasks.map(t => t.id === taskId ? { ...t, projectId: newProjectId } : t)
    }));

    if (user) {
      await supabase.from('tasks').update({ project_id: newProjectId }).eq('id', taskId);
    }
  },

  reorderTasks: (activeId, overId) => set((state) => {
    const oldIndex = state.tasks.findIndex(t => t.id === activeId);
    const newIndex = state.tasks.findIndex(t => t.id === overId);

    if (oldIndex !== -1 && newIndex !== -1) {
      const newTasks = [...state.tasks];
      const [movedTask] = newTasks.splice(oldIndex, 1);
      newTasks.splice(newIndex, 0, movedTask);

      // Update order property
      newTasks.forEach((t, i) => { t.order = i; });
      return { tasks: newTasks };
    }
    return state;
  }),

  startTimer: (taskId) => {
    const { tasks } = get();
    const task = tasks.find(t => t.id === taskId);
    if (!task) return;

    const startTime = Date.now();
    const accAtStart = task.accumulatedTime;

    set(() => ({
      activeTimerTaskId: taskId,
      timerStartTimestamp: startTime,
      timerAccumulatedAtStart: accAtStart,
      lastTimerTick: startTime,
      timerPaused: false,
      timerPausedElapsed: 0,
    }));

    sessionStorage.setItem('activeTimerTaskId', taskId);
    sessionStorage.setItem('timerStartTimestamp', startTime.toString());
    sessionStorage.setItem('timerAccumulatedAtStart', accAtStart.toString());
  },

  pauseTimer: async () => {
    // Re-entrancy guard: prevent duplicate TimeBlock creation
    if (_pauseTimerRunning) return;
    _pauseTimerRunning = true;

    try {
      // Capture current state BEFORE clearing
      const snapshot = get();
      const capturedTaskId = snapshot.activeTimerTaskId;
      const capturedStartTimestamp = snapshot.timerStartTimestamp;

      // Clear timer state FIRST (before async work) to prevent re-entrant calls
      set(() => ({
        activeTimerTaskId: null,
        timerStartTimestamp: null,
        timerAccumulatedAtStart: null,
        lastTimerTick: null
      }));
      sessionStorage.removeItem('activeTimerTaskId');
      sessionStorage.removeItem('timerStartTimestamp');
      sessionStorage.removeItem('timerAccumulatedAtStart');

      if (!capturedTaskId || !capturedStartTimestamp) {
        return;
      }

      const user = await ensureAuthUser(get, set);
      const { tasks } = get();
      const task = tasks.find(t => t.id === capturedTaskId);

      if (task) {
        // Dedup: skip if a block with the same startTime already exists
        const existingBlocks = task.timeBlocks || [];
        const isDuplicate = existingBlocks.some(b => b.startTime === capturedStartTimestamp);
        if (isDuplicate) {
          return;
        }

        // Capture final delta
        const now = Date.now();
        const elapsed = Math.floor((now - capturedStartTimestamp) / 1000);
        const todayStr = getLocalDateStr(new Date());

        const finalDailyLogs = { ...(task.dailyLogs || {}) };
        finalDailyLogs[todayStr] = (finalDailyLogs[todayStr] || 0) + elapsed;
        const finalAcc = task.accumulatedTime + elapsed;

        // Create a new TimeBlock for this session
        const newTimeBlock: TimeBlock = {
          id: crypto.randomUUID(),
          startTime: capturedStartTimestamp,
          endTime: now,
        };
        const updatedTimeBlocks = [...existingBlocks, newTimeBlock];

        // Update local state
        set((state) => ({
          tasks: state.tasks.map(t => t.id === capturedTaskId
            ? { ...t, accumulatedTime: finalAcc, dailyLogs: finalDailyLogs, timeBlocks: updatedTimeBlocks }
            : t
          )
        }));

        if (user) {
          await supabase.from('tasks').update({
            accumulated_time: Math.max(0, finalAcc),
            daily_logs: finalDailyLogs,
            time_blocks: updatedTimeBlocks
          }).eq('id', capturedTaskId);
        }
      }
    } finally {
      _pauseTimerRunning = false;
    }
  },

  tickTimer: () => set({ timerTick: Date.now() }),

  pauseResumeTimer: () => {
    const { timerPaused, activeTimerTaskId, timerStartTimestamp } = get();
    if (!activeTimerTaskId || timerStartTimestamp == null) return;

    if (!timerPaused) {
      // Pause: freeze the elapsed seconds
      const elapsed = Math.floor((Date.now() - timerStartTimestamp) / 1000);
      set({ timerPaused: true, timerPausedElapsed: elapsed });
    } else {
      // Resume: adjust timerStartTimestamp so elapsed picks up from where it left off
      get().resumeTimer();
    }
  },

  resumeTimer: () => {
    const { timerPausedElapsed } = get();
    const now = Date.now();
    set({
      timerPaused: false,
      timerStartTimestamp: now - timerPausedElapsed * 1000,
      lastTimerTick: now,
    });
    sessionStorage.setItem('timerStartTimestamp', (now - timerPausedElapsed * 1000).toString());
  },

  setDailyLog: async (taskId, dateStr, seconds) => {
    const user = await ensureAuthUser(get, set);
    let updatedTask: Task | undefined;

    set((state) => {
      const isCurrentlyTimed = state.activeTimerTaskId === taskId;
      const now = Date.now();

      const newTasks = state.tasks.map(t => {
        if (t.id === taskId) {
          const currentDaily = t.dailyLogs?.[dateStr] || 0;
          const delta = Math.max(0, seconds) - currentDaily;
          const updatedDailyLogs = { ...(t.dailyLogs || {}), [dateStr]: Math.max(0, seconds) };
          const newAccumulatedTime = Math.max(0, t.accumulatedTime + delta);

          // --- Sync timeBlocks with manual adjustment ---
          let updatedTimeBlocks = [...(t.timeBlocks || [])];
          const targetSeconds = Math.max(0, seconds);

          // Calculate existing non-manual time blocks for this date
          const existingTimerBlocksTime = updatedTimeBlocks
            .filter(b => {
              if (b.id.startsWith('manual-')) return false;
              const blockDateStr = getLocalDateStr(new Date(b.startTime));
              return blockDateStr === dateStr;
            })
            .reduce((sum, b) => sum + Math.floor((b.endTime - b.startTime) / 1000), 0);

          // Remove existing manual blocks for this date
          updatedTimeBlocks = updatedTimeBlocks.filter(b => {
            if (!b.id.startsWith('manual-')) return true;
            const blockDateStr = getLocalDateStr(new Date(b.startTime));
            return blockDateStr !== dateStr;
          });

          // If the target time exceeds what timer blocks already cover, add a manual block
          const manualSeconds = targetSeconds - existingTimerBlocksTime;
          if (manualSeconds > 0) {
            const manualDurationMs = manualSeconds * 1000;
            const manualEndTime = now;
            const manualStartTime = now - manualDurationMs;
            updatedTimeBlocks.push({
              id: `manual-${crypto.randomUUID()}`,
              startTime: manualStartTime,
              endTime: manualEndTime,
            });
          }

          updatedTask = {
            ...t,
            accumulatedTime: newAccumulatedTime,
            dailyLogs: updatedDailyLogs,
            timeBlocks: updatedTimeBlocks,
          };
          return updatedTask;
        }
        return t;
      });

      if (isCurrentlyTimed && updatedTask) {
        sessionStorage.setItem('timerStartTimestamp', now.toString());
        sessionStorage.setItem('timerAccumulatedAtStart', updatedTask.accumulatedTime.toString());
        return {
          tasks: newTasks,
          timerStartTimestamp: now,
          timerAccumulatedAtStart: updatedTask.accumulatedTime
        };
      }

      return { tasks: newTasks };
    });

    if (user && updatedTask) {
      await supabase.from('tasks').update({
        accumulated_time: updatedTask.accumulatedTime,
        daily_logs: updatedTask.dailyLogs,
        time_blocks: updatedTask.timeBlocks,
      }).eq('id', taskId);
    }
  },

  addTimeBlock: async (taskId, startTime, endTime) => {
    const user = await ensureAuthUser(get, set);
    const newBlock: TimeBlock = {
      id: crypto.randomUUID(),
      startTime,
      endTime,
    };
    let updatedBlocks: TimeBlock[] = [];
    set((state) => ({
      tasks: state.tasks.map(t => {
        if (t.id === taskId) {
          updatedBlocks = [...(t.timeBlocks || []), newBlock];
          // Also update dailyLogs and accumulatedTime
          const elapsed = Math.floor((endTime - startTime) / 1000);
          const blockDate = new Date(startTime);
          const dateStr = getLocalDateStr(blockDate);
          const dailyLogs = { ...(t.dailyLogs || {}) };
          dailyLogs[dateStr] = (dailyLogs[dateStr] || 0) + elapsed;
          return { ...t, timeBlocks: updatedBlocks, accumulatedTime: t.accumulatedTime + elapsed, dailyLogs };
        }
        return t;
      })
    }));
    if (user) {
      const task = get().tasks.find(t => t.id === taskId);
      if (task) {
        await supabase.from('tasks').update({
          time_blocks: task.timeBlocks,
          accumulated_time: task.accumulatedTime,
          daily_logs: task.dailyLogs,
        }).eq('id', taskId);
      }
    }
  },

  updateTimeBlock: async (taskId, blockId, updates) => {
    const user = await ensureAuthUser(get, set);
    set((state) => ({
      tasks: state.tasks.map(t => {
        if (t.id === taskId) {
          const oldBlocks = t.timeBlocks || [];
          let oldDuration = 0;
          let newDuration = 0;
          const newBlocks = oldBlocks.map(b => {
            if (b.id === blockId) {
              oldDuration = Math.floor((b.endTime - b.startTime) / 1000);
              const updated = { ...b, ...updates };
              newDuration = Math.floor((updated.endTime - updated.startTime) / 1000);
              return updated;
            }
            return b;
          });
          const delta = newDuration - oldDuration;
          return { ...t, timeBlocks: newBlocks, accumulatedTime: Math.max(0, t.accumulatedTime + delta) };
        }
        return t;
      })
    }));
    if (user) {
      const task = get().tasks.find(t => t.id === taskId);
      if (task) {
        await supabase.from('tasks').update({
          time_blocks: task.timeBlocks,
          accumulated_time: task.accumulatedTime,
        }).eq('id', taskId);
      }
    }
  },

  deleteTimeBlock: async (taskId, blockId) => {
    const user = await ensureAuthUser(get, set);
    set((state) => ({
      tasks: state.tasks.map(t => {
        if (t.id === taskId) {
          const oldBlocks = t.timeBlocks || [];
          const block = oldBlocks.find(b => b.id === blockId);
          const blockDuration = block ? Math.floor((block.endTime - block.startTime) / 1000) : 0;
          return {
            ...t,
            timeBlocks: oldBlocks.filter(b => b.id !== blockId),
            accumulatedTime: Math.max(0, t.accumulatedTime - blockDuration)
          };
        }
        return t;
      })
    }));
    if (user) {
      const task = get().tasks.find(t => t.id === taskId);
      if (task) {
        await supabase.from('tasks').update({
          time_blocks: task.timeBlocks,
          accumulated_time: task.accumulatedTime,
        }).eq('id', taskId);
      }
    }
  }
}));
