import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Calendar, MapPin, Users, BookOpen, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/context/AuthContext";
import { cn } from "@/lib/utils";
import { submitProgramInterest, type UpcomingProgram } from "@/api/lms";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** One row for a public cohort — /public/catalog data, the same feed the
 * marketing site uses. Clicking the row (or "Register now") opens the full
 * program page (`/learn/programs/$cohortId`, 2026-08-08) — description,
 * curriculum, sessions, location/map, and the full registration form live
 * there now, not inline here. `planned` cohorts keep the lightweight
 * "Notify me" dialog on the row itself — interest is a low-commitment lead
 * capture, not worth sending through a full page.
 */
export function UpcomingProgramRow({ program }: { program: UpcomingProgram }) {
  const navigate = useNavigate();
  const [interestOpen, setInterestOpen] = useState(false);
  const d = program.starts_on ? new Date(program.starts_on) : null;
  const isPlanned = program.status === "planned";

  const openProgram = () => void navigate({ to: "/learn/programs/$cohortId", params: { cohortId: program.cohort_id } });

  return (
    <div
      onClick={openProgram}
      className="py-3.5 border-b border-border/60 last:border-0 flex items-center gap-4 cursor-pointer hover:bg-foreground/5 transition-colors -mx-3 px-3 rounded-xl"
    >
      <div className="w-12 shrink-0 text-center rounded-lg bg-muted py-1.5">
        <div className="text-[10px] font-semibold uppercase tracking-wide text-primary">
          {d ? MONTHS[d.getMonth()] : "—"}
        </div>
        <div className="font-display text-lg font-bold leading-tight">{d ? d.getDate() : "?"}</div>
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold truncate">{program.program_name}</span>
          {isPlanned && (
            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-muted text-muted-foreground shrink-0">
              Coming soon
            </span>
          )}
        </div>
        <div className="flex items-center gap-3 mt-1 text-xs text-muted-foreground flex-wrap">
          {(program.location_name ?? program.location) && (
            <span className="flex items-center gap-1"><MapPin className="size-3" />{program.location_name ?? program.location}</span>
          )}
          {program.location_address && (
            <span>{program.location_address}</span>
          )}
          {program.location_maps_url && (
            <a
              href={program.location_maps_url} target="_blank" rel="noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="flex items-center gap-0.5 text-primary hover:underline"
            >
              map <ExternalLink className="size-3" />
            </a>
          )}
          {program.spots_left != null ? (
            <span className="flex items-center gap-1"><Users className="size-3" />{program.spots_left} left</span>
          ) : (
            <span className="flex items-center gap-1"><Calendar className="size-3" />{program.price_display}</span>
          )}
          {program.curriculum_titles.length > 0 && (
            <span className="flex items-center gap-1"><BookOpen className="size-3" />{program.curriculum_titles.length} modules</span>
          )}
        </div>
      </div>
      <div className="shrink-0" onClick={(e) => e.stopPropagation()}>
        {isPlanned ? (
          <Button size="sm" variant="outline" onClick={() => setInterestOpen(true)}>Notify me</Button>
        ) : (
          <Button size="sm" onClick={openProgram}>Register now</Button>
        )}
      </div>

      {isPlanned && <NotifyMeDialog program={program} open={interestOpen} onOpenChange={setInterestOpen} />}
    </div>
  );
}

function ProgramStatusChip({ isPlanned }: { isPlanned: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-[10px] px-2 py-1 text-[11px] font-semibold",
        isPlanned ? "bg-sp-high text-sp-muted" : "bg-sp-cta text-white",
      )}
    >
      {isPlanned ? "Coming soon" : "Open for registration"}
    </span>
  );
}

function ProgramDateBlock({
  startsOn,
  size,
}: {
  startsOn: string | null;
  size: "lg" | "sm";
}) {
  const d = startsOn ? new Date(startsOn) : null;
  return (
    <div
      className={cn(
        "flex shrink-0 flex-col items-center justify-center rounded-[10px]",
        size === "lg" ? "h-20 w-20 sm:h-24 sm:w-24" : "h-14 w-14",
        d ? "bg-sp-cta text-white" : "bg-sp-high text-sp-ink",
      )}
    >
      <span
        className={cn(
          "font-bold uppercase leading-none tracking-wider",
          size === "lg" ? "text-[11px]" : "text-[9px]",
          d ? "text-white/80" : "text-sp-muted",
        )}
      >
        {d ? MONTHS[d.getMonth()] : "TBA"}
      </span>
      <span
        className={cn(
          "mt-1 font-display font-extrabold leading-none tabular-nums",
          size === "lg" ? "text-3xl sm:text-4xl" : "text-xl",
        )}
      >
        {d ? d.getDate() : "?"}
      </span>
    </div>
  );
}

function ProgramMeta({
  program,
  size = "sm",
}: {
  program: UpcomingProgram;
  size?: "lg" | "sm";
}) {
  const location = program.location_name ?? program.location;
  const iconClass = size === "lg" ? "size-3.5 shrink-0" : "size-3 shrink-0";
  const linkIconClass = size === "lg" ? "size-3.5" : "size-3";

  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-x-4 gap-y-1.5 text-muted-foreground",
        size === "lg" ? "text-xs sm:text-sm" : "text-[11px] sm:text-xs",
      )}
    >
      {location && (
        <span className="inline-flex items-center gap-1.5">
          <MapPin className={iconClass} />
          {location}
        </span>
      )}
      {program.location_maps_url && (
        <a
          href={program.location_maps_url}
          target="_blank"
          rel="noreferrer"
          onClick={(e) => e.stopPropagation()}
          className="inline-flex items-center gap-1 font-medium text-sp-cta hover:underline dark:text-sp-accent"
        >
          map <ExternalLink className={linkIconClass} />
        </a>
      )}
      {program.spots_left != null && (
        <span className="inline-flex items-center gap-1.5">
          <Users className={iconClass} />
          {program.spots_left} {program.spots_left === 1 ? "spot" : "spots"} left
        </span>
      )}
      <span className="inline-flex items-center gap-1.5">
        <Calendar className={iconClass} />
        {program.price_display}
      </span>
      {program.curriculum_titles.length > 0 && (
        <span className="inline-flex items-center gap-1.5">
          <BookOpen className={iconClass} />
          {program.curriculum_titles.length} {program.curriculum_titles.length === 1 ? "module" : "modules"}
        </span>
      )}
    </div>
  );
}

/** Option B — large featured card for the first upcoming program (home page). */
export function UpcomingProgramFeaturedCard({ program }: { program: UpcomingProgram }) {
  const navigate = useNavigate();
  const [interestOpen, setInterestOpen] = useState(false);
  const isPlanned = program.status === "planned";

  const openProgram = () =>
    void navigate({ to: "/learn/programs/$cohortId", params: { cohortId: program.cohort_id } });

  return (
    <>
      <Card
        onClick={openProgram}
        className="group cursor-pointer overflow-hidden rounded-[10px] p-0"
      >
        <div className="flex flex-1 flex-col gap-5 p-6 sm:p-8">
          <div className="flex items-start gap-4 sm:gap-5">
            <ProgramDateBlock startsOn={program.starts_on} size="lg" />
            <div className="min-w-0 flex-1">
              <ProgramStatusChip
                isPlanned={isPlanned}
              />
              <h3 className="mt-2 font-display text-2xl font-extrabold leading-tight tracking-tight text-foreground transition-colors group-hover:text-sp-cta sm:text-3xl dark:group-hover:text-sp-accent">
                {program.program_name}
              </h3>
            </div>
          </div>

          <ProgramMeta program={program} size="lg" />

          {program.description && (
            <p className="text-sm leading-relaxed text-muted-foreground">{program.description}</p>
          )}

          <div
            className="mt-auto flex flex-wrap items-center gap-3 pt-2"
            onClick={(e) => e.stopPropagation()}
          >
            <Button
              className="h-11 rounded-[10px] px-5 text-sm font-semibold"
              onClick={() => {
                if (isPlanned) setInterestOpen(true);
                else openProgram();
              }}
            >
              {isPlanned ? "Notify me" : "Register now"}
            </Button>
            <Button
              variant="outline"
              className="h-11 rounded-[10px] border-2 border-sp-control px-5 text-sm font-semibold hover:bg-sp-high"
              onClick={openProgram}
            >
              Program details
            </Button>
          </div>
        </div>
      </Card>
      {isPlanned && (
        <NotifyMeDialog program={program} open={interestOpen} onOpenChange={setInterestOpen} />
      )}
    </>
  );
}

/** Option B — compact card for the remaining upcoming programs (home page). */
export function UpcomingProgramCompactCard({ program }: { program: UpcomingProgram }) {
  const navigate = useNavigate();
  const [interestOpen, setInterestOpen] = useState(false);
  const isPlanned = program.status === "planned";

  const openProgram = () =>
    void navigate({ to: "/learn/programs/$cohortId", params: { cohortId: program.cohort_id } });

  return (
    <>
      <Card
        onClick={openProgram}
        className="group flex-1 cursor-pointer overflow-hidden rounded-[10px] p-0"
      >
        <div className="flex flex-1 flex-col gap-4 p-4 sm:flex-row sm:items-center sm:p-5">
          <div className="flex min-w-0 flex-1 items-start gap-3.5 sm:items-center sm:gap-4">
            <ProgramDateBlock startsOn={program.starts_on} size="sm" />
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-display text-base font-extrabold leading-snug tracking-tight text-foreground transition-colors group-hover:text-sp-cta dark:group-hover:text-sp-accent">
                  {program.program_name}
                </h3>
                <ProgramStatusChip isPlanned={isPlanned} />
              </div>
              <ProgramMeta program={program} />
            </div>
          </div>

          <div className="shrink-0" onClick={(e) => e.stopPropagation()}>
            <Button
              variant={isPlanned ? "outline" : "default"}
              className={cn(
                "h-9 w-full rounded-[10px] px-3.5 text-xs font-semibold sm:w-auto",
                isPlanned && "border-2 border-sp-control hover:bg-sp-high",
              )}
              onClick={() => {
                if (isPlanned) setInterestOpen(true);
                else openProgram();
              }}
            >
              {isPlanned ? "Notify me" : "Register"}
            </Button>
          </div>
        </div>
      </Card>
      {isPlanned && (
        <NotifyMeDialog program={program} open={interestOpen} onOpenChange={setInterestOpen} />
      )}
    </>
  );
}

function NotifyMeDialog({
  program, open, onOpenChange,
}: { program: UpcomingProgram; open: boolean; onOpenChange: (open: boolean) => void }) {
  // Pre-fill for a signed-in student — this dialog also serves anonymous
  // marketing-site visitors (submitProgramInterest is a public lead-capture
  // endpoint, not tied to accounts), so a blank form is right for THEM, but
  // asking someone who's already logged in to retype what we already know
  // about them is just friction.
  const { user } = useAuth();
  const [name, setName] = useState(user?.full_name ?? "");
  const [email, setEmail] = useState(user?.email ?? "");
  const [phone, setPhone] = useState(user?.phone ?? "");
  const [website, setWebsite] = useState(""); // honeypot — never shown to a real user
  const [error, setError] = useState("");
  const [result, setResult] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const reset = () => {
    setName(user?.full_name ?? ""); setEmail(user?.email ?? ""); setPhone(user?.phone ?? "");
    setWebsite(""); setError(""); setResult(null);
  };

  const submit = async () => {
    setSubmitting(true);
    setError("");
    try {
      const res = await submitProgramInterest(program.interest_endpoint, {
        student_name: name.trim(), email: email.trim(), phone: phone.trim(), ...(website ? { website } : {}),
      });
      setResult(res.message);
    } catch (e: unknown) {
      const detail = (e as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      setError(typeof detail === "string" ? detail : "Something went wrong — please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { onOpenChange(v); if (!v) reset(); }}>
      <DialogContent className="max-w-md" onClick={(e) => e.stopPropagation()}>
        <DialogTitle>Notify me — {program.program_name}</DialogTitle>
        {result ? (
          <div className="flex flex-col gap-4">
            <p className="text-sm text-foreground">{result}</p>
            <Button onClick={() => onOpenChange(false)}>Done</Button>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <p className="text-sm text-muted-foreground">We'll email you the moment registration opens.</p>
            <input
              value={name} onChange={(e) => setName(e.target.value)} placeholder="Full name" autoFocus
              className="w-full h-10 px-3 border border-border bg-card text-foreground rounded-xl text-sm focus:outline-none focus:border-primary transition-colors"
            />
            <input
              value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" type="email"
              className="w-full h-10 px-3 border border-border bg-card text-foreground rounded-xl text-sm focus:outline-none focus:border-primary transition-colors"
            />
            <input
              value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Phone"
              className="w-full h-10 px-3 border border-border bg-card text-foreground rounded-xl text-sm focus:outline-none focus:border-primary transition-colors"
            />
            {/* Honeypot — off-screen, never shown to a real user; a bot filling every field fills this too. */}
            <input
              value={website} onChange={(e) => setWebsite(e.target.value)} tabIndex={-1} autoComplete="off"
              className="absolute -left-[9999px] w-px h-px opacity-0" aria-hidden="true"
            />
            {error && <p className="text-xs text-red-500">{error}</p>}
            <Button
              onClick={() => void submit()}
              disabled={!name.trim() || !email.trim() || !phone.trim() || submitting}
            >
              {submitting ? "Sending..." : "Notify me"}
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
