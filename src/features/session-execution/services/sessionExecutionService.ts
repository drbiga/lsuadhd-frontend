import axios, { AxiosError } from "axios";
import api from "@/services/api";
import iamService from "@/services/iam";
import { toast } from "react-toastify";

export type Student = {
    name: string;
    sessions: Session[];
    sessions_analytics: SessionAnalytics[];
    survey_id?: number;
    active_session: Session;
    group?: string;
}

export type SessionAnalytics = {
    session_seqnum: number;
    percentage_time_distracted: number;
    percentage_time_normal: number;
    percentage_time_focused: number;
}

export type Session = {
    seqnum: number;
    start_link: string;
    is_passthrough: boolean;
    has_feedback: boolean;
    no_equipment?: boolean;
    stage: Stage;
    feedbacks: Feedback[];
    readcomp_link?: string;
    post_link?: string;
}

export type Feedback = {
    personal_analytics_data: PersonalAnalyticsData;
    classifier_data: ClassifierData;
    output?: FeedbackType;
}

export enum FeedbackType {
    FOCUSED = 'focused',
    NORMAL = 'normal',
    DISTRACTED = 'distracted'
}

export type PersonalAnalyticsData = {
    num_mouse_clicks: number;
    mouse_move_distance: number;
    mouse_scroll_distance: number;
    num_keyboard_strokes: number;
    attention_feedback: FeedbackType;
}

export type ClassifierData = {
    screenshot: string;
    prediction: FeedbackType;
}

export type SessionProgressData = {
    stage: Stage;
    remainingTimeSeconds: number;
}

export enum Stage {
    WAITING = 'waiting',
    READCOMP = 'readcomp',
    HOMEWORK = 'homework',
    SURVEY = 'survey',
    FINISHED = 'finished',
}

export type ProgressFeedStatus = "live" | "reconnecting";

class SessionExecutionService {
    private websocket: WebSocket | null;
    private isUploading: boolean;
    // --- the live progress feed's bookkeeping (see startProgressFeed) ---
    private feedIsRunning = false;
    private feedStudentName: string | null = null;
    private feedUpdateCallback: ((progress: SessionProgressData) => void) | null = null;
    private feedStatusCallback: ((status: ProgressFeedStatus) => void) | null = null;
    private lastKnownProgress: SessionProgressData | null = null;
    private lastProgressArrivedAtMs = 0;
    private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    private reconnectDelayMs = 3000;
    private progressAskInFlight = false;
    private lastProgressAskSentAtMs = 0;
    private watchdogTimer: ReturnType<typeof setInterval> | null = null;
    private handleTabBecameVisible = () => {
        if (document.visibilityState === "visible") {
            // A tab coming back from the background is the moment stale state
            // hurts most: repaint from the backend right away
            this.resyncProgressNow();
        }
    };

    public constructor() {
        this.websocket = null;
        this.isUploading = false;
    }

    /** The page registers here to learn when the feed is down ("reconnecting"). */
    public onProgressFeedStatus(callback: (status: ProgressFeedStatus) => void) {
        this.feedStatusCallback = callback;
    }

    /**
     * Keeps the session screen alive no matter what happens to the connection.
     * One websocket delivers a progress message every second; this wrapper adds
     * what the bare socket never had: reconnection after any drop, a repaint
     * from a plain HTTP ask whenever the tab wakes up or the feed looks dead,
     * and a slow poll through the stages where the backend is silent on purpose
     * (the survey-wait windows).
     */
    private startProgressFeed(studentName: string, updateCallback: (progress: SessionProgressData) => void) {
        this.stopProgressFeed();
        this.feedIsRunning = true;
        this.feedStudentName = studentName;
        this.feedUpdateCallback = updateCallback;
        this.lastKnownProgress = null;
        this.reconnectDelayMs = 3000;
        this.lastProgressArrivedAtMs = Date.now();
        this.openProgressSocket();
        this.watchdogTimer = setInterval(() => this.watchdogTick(), 5000);
        document.addEventListener("visibilitychange", this.handleTabBecameVisible);
    }

    private stopProgressFeed() {
        this.feedIsRunning = false;
        if (this.reconnectTimer) { clearTimeout(this.reconnectTimer); this.reconnectTimer = null; }
        if (this.watchdogTimer) { clearInterval(this.watchdogTimer); this.watchdogTimer = null; }
        document.removeEventListener("visibilitychange", this.handleTabBecameVisible);
        this.feedUpdateCallback = null;
        if (this.websocket) {
            this.websocket.onclose = null;
            this.websocket.onerror = null;
            this.websocket.close();
            this.websocket = null;
        }
    }

    private openProgressSocket() {
        if (!this.feedStudentName) return;
        if (this.reconnectTimer) { clearTimeout(this.reconnectTimer); this.reconnectTimer = null; }
        if (this.websocket) {
            this.websocket.onclose = null;
            this.websocket.onerror = null;
            this.websocket.close();
        }
        const socket = createWebSocket(this.feedStudentName);
        socket.addEventListener("message", (event) => {
            const data = JSON.parse(event.data);
            this.applyProgress({ stage: data.stage, remainingTimeSeconds: data.remaining_time });
        });
        socket.addEventListener("open", () => {
            this.feedStatusCallback?.("live");
            // Repaint immediately instead of waiting for the next tick
            this.askBackendForProgress();
        });
        socket.onclose = () => this.handleFeedDown();
        socket.onerror = () => this.handleFeedDown();
        this.websocket = socket;
    }

    private applyProgress(progress: SessionProgressData) {
        // A stale in-flight answer must never repaint a screen whose feed was
        // stopped (e.g. pulling the student off the Finished screen)
        if (!this.feedIsRunning) return;
        this.reconnectDelayMs = 3000;
        this.lastKnownProgress = progress;
        this.lastProgressArrivedAtMs = Date.now();
        this.initiateTrackingUpload(progress.stage, progress.remainingTimeSeconds);
        this.feedUpdateCallback?.(progress);
        this.feedStatusCallback?.("live");
        if (progress.stage === Stage.FINISHED) {
            this.stopProgressFeed();
        }
    }

    private handleFeedDown() {
        if (!this.feedIsRunning || this.reconnectTimer) return;
        this.feedStatusCallback?.("reconnecting");
        this.reconnectTimer = setTimeout(() => {
            this.reconnectTimer = null;
            if (!this.feedIsRunning) return;
            this.openProgressSocket();
        }, this.reconnectDelayMs);
        // Back off while the connection keeps failing; any applied progress resets this
        this.reconnectDelayMs = Math.min(this.reconnectDelayMs * 2, 30000);
    }

    /** The backend is silent on purpose while it waits for a survey submission. */
    private backendIsExpectedToBeSilent(): boolean {
        const progress = this.lastKnownProgress;
        if (!progress) return false;
        const waitingStage = progress.stage === Stage.READCOMP || progress.stage === Stage.SURVEY || progress.stage === Stage.WAITING;
        return waitingStage && progress.remainingTimeSeconds <= 1;
    }

    private watchdogTick() {
        if (!this.feedIsRunning) return;
        const silentForMs = Date.now() - this.lastProgressArrivedAtMs;
        if (this.backendIsExpectedToBeSilent()) {
            // No messages are coming by design; a slow poll still notices the
            // stage change even if the socket silently died meanwhile
            if (silentForMs > 30000) this.askBackendForProgress();
            return;
        }
        // During a countdown a healthy feed ticks every second. A dead socket
        // gets replaced, and the plain HTTP ask keeps the display moving even
        // when websockets as such are blocked (proxy, antivirus)
        if (silentForMs > 15000) {
            this.feedStatusCallback?.("reconnecting");
            this.openProgressSocket();
            this.askBackendForProgress();
        }
    }

    private async askBackendForProgress(force = false) {
        if (!this.feedStudentName || this.progressAskInFlight) return;
        // Damping: a failing backend must not be hammered by the 5-second ticks
        if (!force && Date.now() - this.lastProgressAskSentAtMs < 20000) return;
        this.progressAskInFlight = true;
        this.lastProgressAskSentAtMs = Date.now();
        try {
            const progress = await this.getSessionProgress(this.feedStudentName);
            this.applyProgress(progress);
        } catch {
            // The watchdog keeps retrying; a failed ask must never crash the feed
        } finally {
            this.progressAskInFlight = false;
        }
    }

    /** Repaint from the backend now, and make sure the socket is fresh. */
    public resyncProgressNow() {
        if (!this.feedIsRunning) return;
        this.askBackendForProgress(true);
        if (!this.websocket || this.websocket.readyState !== WebSocket.OPEN) {
            this.openProgressSocket();
        }
    }

    public async createStudent(studentName: string, studentPassword: string): Promise<Student> {
        const response = await api.post('/session_execution/student', {}, {
            params: {
                student_name: studentName,
                password: studentPassword
            }
        });
        return response.data;
    }

    public async getAllStudents(): Promise<Student[]> {
        const response = await api.get(
            '/session_execution/students',
            {
                params: {
                    name_manager_requesting_operation: iamService.getCurrentSession().user.username
                }
            }
        );
        return response.data;
    }

    public async getStudent(studentName: string): Promise<Student> {
        const response = await api.get('/session_execution/student', { params: { student_name: studentName } });
        return response.data;
    }

    public async getRemainingSessionsForStudent(studentName: string): Promise<Session[]> {
        let response;
        try {
            response = await api.get(`/session_execution/student/${studentName}/remaining_sessions`);
        } catch (error) {
            if (error instanceof AxiosError) {
                console.error('Error getting remaining sessions:', error);
                throw new Error(error.response?.data.detail.message);
            } else {
                console.error('Error getting remaining sessions:', error);
                throw new Error('There was a problem when getting your remaining sessions');
            }
        }
        return response.data;
    }

    public async startSessionForStudent(studentName: string, /* goalPercentage: number | undefined */ _goalPercentage: number | undefined, updateCallback: (sessionProgressData: SessionProgressData) => void): Promise<Session> {
        try {
            const response = await api.post(`/session_execution/student/${studentName}/session` /* , {}, {
                params: {
                    goal_percentage: goalPercentage
                }
            } */);

            this.startProgressFeed(studentName, updateCallback);

            try {
                await axios.post('http://localhost:8001/collection');
            } catch {
                toast.error('The feedback collection tool is not running. This was not supposed to happen. Please let someone know as soon as possible.')
            }
            return response.data;
        } catch (error) {
            if (error instanceof AxiosError) {
                toast.error(error.response?.data.detail.message);
                throw new Error();
            } else {
                toast.error('Something went wrong when trying to start a session');
                throw new Error();
            }
        }
    }

    public async startHomeworkForStudent(studentName: string): Promise<void> {
        await api.put(`/session_execution/student/${studentName}/session/homework`);
    }

    public async finishSessionForStudent(studentName: string): Promise<Session> {
        const response = await api.put(`/session_execution/student/${studentName}/session/finished`);

        try {
            await axios.post('http://localhost:8001/stop_collection');
        } catch {
            console.log('Could not stop data collection. The collection service might not be running');
        }

        return response.data;
    }

    public async getSessionProgress(studentName: string): Promise<SessionProgressData> {
        const response = await api.get(`/session_execution/student/${studentName}/session`);
        // "No active session" comes back as HTTP 200 with an err body; treating it
        // as progress would paint an empty stage and mask the failure
        if (!response.data || response.data.status === "err" || response.data.stage === undefined) {
            throw new Error(response.data?.message ?? "No session progress available");
        }
        return {
            remainingTimeSeconds: response.data.remaining_time,
            stage: response.data.stage
        };
    }

    private checkInitiateTrackingConditions(stage: Stage, remainingTimeSeconds: number): boolean {
        return !this.isUploading && stage === Stage.HOMEWORK && remainingTimeSeconds < 10 * 60
    }

    public setUpdateCallback(studentName: string, updateCallback: (sessionProgressData: SessionProgressData) => void) {
        if (!this.feedIsRunning) {
            this.startProgressFeed(studentName, updateCallback);
        }
    }

    public cleanup(): void {
        this.stopProgressFeed();
        this.isUploading = false;
    }

    private initiateTrackingUpload(stage: Stage, remainingTimeSeconds: number) {
        try {
            if (this.checkInitiateTrackingConditions(stage, remainingTimeSeconds)) {
                this.isUploading = true;
                axios.post('http://localhost:8001/tracking');
            }
        } catch {
            console.log('Something went wrong while initiating the tracking database upload')
        }
    }
}

function createWebSocket(studentName: string): WebSocket {
    const session = iamService.getCurrentSession();
    const socket = new WebSocket(`${import.meta.env.VITE_WEBSOCKET_PROTOCOL || "wss"}://${import.meta.env.VITE_BACKEND_HOST}:${import.meta.env.VITE_BACKEND_PORT}${import.meta.env.VITE_BACKEND_PATH_PREFIX}/session_execution/student/${studentName}/session/observer?token=${session.token}`);

    socket.onopen = () => {
        console.log('WebSocket connection established.');
    };

    // A dropped connection is normal (background tabs get suspended); the feed
    // reconnects on its own, so a drop must never delete the session cache.
    return socket;
}


const sessionExecutionService = new SessionExecutionService();

export default sessionExecutionService;
