import { useEffect, useState } from "react";
import axios from "axios";
import api from "@/services/api";
import { Button } from "@/components/ui/button";

// The one-time fix for laptops whose update check cannot reach GitHub:
// one Windows-native web request makes Windows reinstall the missing
// root certificate, and the app can update itself again.
const POWERSHELL_FIX_LINE = "Invoke-WebRequest https://api.github.com -UseBasicParsing";

export function OutdatedLocalServerNotice() {
  const [localServerIsOutdated, setLocalServerIsOutdated] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        // Which build is the laptop running? (A safe read: unlike the update
        // check, this route never shuts the app down.)
        const laptopResponse = await axios.get("http://localhost:8001/version", { timeout: 3000 });
        const laptopBuild: string | undefined = laptopResponse.data?.version;
        if (!laptopBuild || laptopBuild === "source") return;

        // Which build is the newest? The backend answers with the newest
        // exe's fingerprint; the laptop's build id is that fingerprint's
        // first characters, so an up-to-date laptop is always a prefix match.
        const latestResponse = await api.get("/app_releases/latest");
        const latestDigest: string = latestResponse.data?.sha256_digest ?? "";
        if (latestDigest && !latestDigest.startsWith(laptopBuild)) {
          setLocalServerIsOutdated(true);
        }
      } catch {
        // The app is closed or the backend did not answer. Say nothing:
        // this notice must never bother a student by mistake.
      }
    })();
  }, []);

  const copyFixLine = async () => {
    try {
      await navigator.clipboard.writeText(POWERSHELL_FIX_LINE);
      setCopied(true);
      setTimeout(() => setCopied(false), 3000);
    } catch {
      // Clipboard not available: the student can still select the line by hand.
    }
  };

  if (!localServerIsOutdated || dismissed) {
    return null;
  }

  return (
    <div className="max-w-xl mb-8 rounded-xl border border-yellow-600 bg-yellow-950/40 p-5 text-left">
      <h3 className="text-lg font-semibold text-yellow-400 mb-3">
        Your feedback collection app (local server) needs a one-time fix.
      </h3>
      <ol className="list-decimal list-inside flex flex-col gap-3 text-sm text-foreground">
        <li>If you use a VPN (Cloudflare WARP or similar), turn it off.</li>
        <li>
          Open Windows PowerShell (Open the start menu by pressing the windows
          key on your computer → type "PowerShell") and paste this line, then
          press Enter:
          <div className="mt-2 flex items-center gap-2">
            <code className="rounded bg-black/50 px-2 py-1 text-xs text-yellow-200 select-all">
              {POWERSHELL_FIX_LINE}
            </code>
            <Button variant="outline" size="sm" onClick={copyFixLine}>
              {copied ? "Copied!" : "Copy"}
            </Button>
          </div>
        </li>
        <li>
          Close the app window and open the app again. Wait 30 seconds — if it
          closes itself, open it once more.
        </li>
      </ol>
      <p className="mt-4 mb-2 text-xs text-muted-foreground">
        The app window ("local server") looks like this:
      </p>
      <img
        className="rounded-md shadow max-w-full"
        src="/cmd.png"
        alt="The local server's command prompt window"
      />
      <div className="mt-3 flex justify-end">
        <Button variant="link" size="sm" onClick={() => setDismissed(true)}>
          Dismiss
        </Button>
      </div>
    </div>
  );
}
