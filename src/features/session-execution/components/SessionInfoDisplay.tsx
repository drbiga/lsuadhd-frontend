import { ProgressFeedStatus, Session, SessionProgressData, Stage } from "@/features/session-execution/services/sessionExecutionService";
import { presentRemainingTime } from "@/features/session-execution/lib/timeUtils";

interface SessionInfoDisplayProps {
  session: Session | null;
  sessionProgressData: SessionProgressData | null;
  progressFeedStatus?: ProgressFeedStatus;
}

export function SessionInfoDisplay({ session, sessionProgressData, progressFeedStatus }: SessionInfoDisplayProps) {
  if (!session || !sessionProgressData) return null;

  // The backend deliberately waits (and says nothing) while a survey submission
  // is checked; an unexplained frozen 00:00 made students think the app hung
  const isWaitingOnSurveyCheck =
    (sessionProgressData.stage === Stage.READCOMP || sessionProgressData.stage === Stage.SURVEY) &&
    sessionProgressData.remainingTimeSeconds <= 0;

  return (
    <div className="bg-card border border-border rounded-xl p-5 flex flex-col gap-3 shadow-sm">
      <p className="text-2xl font-semibold text-foreground">
        Session #{session.seqnum}
      </p>
      <div className="flex flex-col gap-2">
        <div className="text-sm text-muted-foreground">
          <span className="font-medium">Stage:</span> <span className="text-foreground">{sessionProgressData.stage}</span>
        </div>
        {isWaitingOnSurveyCheck ? (
          <div className="text-sm text-amber-500">
            Waiting for your survey submission — this can take up to 10 minutes.
          </div>
        ) : (
          <div className="text-sm text-muted-foreground">
            <span className="font-medium">Remaining:</span> <span className="text-accent font-semibold">{presentRemainingTime(sessionProgressData.remainingTimeSeconds)}</span>
          </div>
        )}
        {progressFeedStatus === "reconnecting" && (
          <div className="text-xs text-amber-500">
            Reconnecting to the session… your work is still being recorded.
          </div>
        )}
      </div>
    </div>
  );
}
