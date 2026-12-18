import { useRef } from "react";
// import { useEffect } from "react";
import { PageContainer, PageMainContent, PageTitle } from "@/components/layout/Page";
import { PreSessionChecks } from "@/features/pre-session-checks/components/PreSessionChecks";
import { SessionInfoDisplay } from "@/features/session-execution/components/SessionInfoDisplay";
import { SessionStartScreen } from "@/features/session-execution/components/SessionStartScreen";
import { ReadcompStage } from "@/features/session-execution/components/ReadcompStage";
import { HomeworkStage } from "@/features/session-execution/components/HomeworkStage";
import { SurveyStage } from "@/features/session-execution/components/SurveyStage";
import { FinishedStage } from "@/features/session-execution/components/FinishedStage";
import Sidebar, { SidebarHandle } from "@/components/layout/Sidebar";
import { LoadingScreen } from "@/components/common/LoadingScreen";
import { useSessionExecution } from "@/features/session-execution/hooks/useSessionExecution";
import { usePreSessionChecks } from "@/features/pre-session-checks/hooks/usePreSessionChecks";
import { OutdatedLocalServerNotice } from "@/features/pre-session-checks/components/OutdatedLocalServerNotice";
import { Stage } from "@/features/session-execution/services/sessionExecutionService";

export default function NextSession() {
  const sidebarRef = useRef<SidebarHandle>(null);
  const {
    nextSession,
    sessionHasStarted,
    sessionProgressData,
    hasNextSession,
    couldNotLoadNextSession,
    sessionHasEquipment,
    studentGroup,
    startSession
  } = useSessionExecution();

  const {
    completedPreSessionChecks,
    setCompletedPreSessionChecks,
    // goalPercentage,
    // setGoalPercentage,
  } = usePreSessionChecks();

  const handleStartSession = async () => {
    await startSession(/* goalPercentage */);
    sidebarRef.current?.autoCollapse();
  };

  if (couldNotLoadNextSession && !sessionHasStarted) {
    return (
      <PageContainer>
        <Sidebar ref={sidebarRef} />
        <PageMainContent>
          <PageTitle>Next Session</PageTitle>
          <p className="text-muted-foreground text-lg">
            We could not load your next session. Please try again in a few minutes by reloading this page.
          </p>
        </PageMainContent>
      </PageContainer>
    );
  }

  // A failed call ends the loading, so a running session still shows below
  if (hasNextSession === -1 && !couldNotLoadNextSession) {
    return (
      <PageContainer>
        <Sidebar ref={sidebarRef} />
        <PageMainContent>
          <PageTitle>Next Session</PageTitle>
          <LoadingScreen />
        </PageMainContent>
      </PageContainer>
    );
  }

  return (
    <PageContainer>
      <Sidebar ref={sidebarRef} />
      <div className="w-full h-full">
        {!completedPreSessionChecks && hasNextSession !== 0 && !sessionHasStarted && (
          <div className="h-full flex flex-col justify-center items-center">
            <OutdatedLocalServerNotice />
            <div className="text-center">
              <h2 className="text-4xl font-bold mb-3 text-foreground">Welcome Back</h2>
              <p className="text-base text-muted-foreground">
                <span className="font-medium">Up Next:</span> <span className="text-accent font-semibold">Session {nextSession?.seqnum}</span>
              </p>
            </div>
            <div className="rounded-xl p-6 max-w-md text-center">
              <p className="text-foreground mb-6">
                You are about to go through some pre-session checks. Please press begin when you're ready!
              </p>
              <PreSessionChecks
                session={nextSession}
                completedCallback={(/* goal */) => {
                  setCompletedPreSessionChecks(true);
                  // setGoalPercentage(goal);
                }}
                studentGroupEnvironment={studentGroup}
              />
            </div>
          </div>
        )}

        {completedPreSessionChecks && !sessionHasStarted && hasNextSession === 1 && nextSession && (
          <SessionStartScreen
            session={nextSession}
            onStartSession={handleStartSession}
          />
        )}

        {sessionHasStarted && sessionProgressData && sessionProgressData.stage !== Stage.HOMEWORK && (
          <div className="relative">
            <div className="absolute top-5 left-5">
              <SessionInfoDisplay
                session={nextSession}
                sessionProgressData={sessionProgressData}
              />
              
              {sessionProgressData.stage === Stage.READCOMP && nextSession?.readcomp_link && (
                <div>
                  <button className="bg-gradient-to-r from-slate-700/80 to-slate-600/80 py-2 px-4 rounded-sm">
                    <a href={nextSession.readcomp_link} target="_blank">
                      Open reading-comprehension in separate tab
                    </a>
                  </button>
                </div>
              )}
              
              {sessionProgressData.stage === Stage.SURVEY && nextSession?.post_link && (
                <div>
                  <button className="bg-gradient-to-r from-slate-700/80 to-slate-600/80 py-2 px-4 rounded-sm">
                    <a href={nextSession.post_link} target="_blank">
                      Open post-survey in separate tab
                    </a>
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {sessionHasStarted && sessionProgressData?.stage === Stage.HOMEWORK && (
          <header className="w-full pl-10 pt-8 max-w-[84vw] flex justify-between px-5 fixed">
            <PageTitle>Next Session</PageTitle>
          </header>
        )}

        {sessionHasStarted && sessionProgressData && nextSession && (
          <>
            {sessionProgressData.stage === Stage.READCOMP && (
              <ReadcompStage
                session={nextSession}
                sessionProgressData={sessionProgressData}
              />
            )}

            {sessionProgressData.stage === Stage.HOMEWORK && (
              <HomeworkStage
                session={nextSession}
                sessionProgressData={sessionProgressData}
              />
            )}

            {sessionProgressData.stage === Stage.SURVEY && (
              <SurveyStage
                session={nextSession}
                sessionProgressData={sessionProgressData}
              />
            )}

            {sessionProgressData.stage === Stage.FINISHED && (
              <FinishedStage
                hasEquipment={sessionHasEquipment}
              />
            )}
          </>
        )}
        {!sessionHasStarted && hasNextSession === 0 && (
          <div className="pl-16 pt-8">
            <div className="rounded-xl p-8 max-w-2xl">
              <h2 className="text-3xl mb-4 font-bold text-foreground">Congratulations! <span className="animate-bounce inline-block">🎉</span></h2>
              <p className="text-muted-foreground text-lg">
                You have completed all of your sessions. Excellent work!
              </p>
            </div>
          </div>
        )}
      </div>
    </PageContainer>
  );
}
