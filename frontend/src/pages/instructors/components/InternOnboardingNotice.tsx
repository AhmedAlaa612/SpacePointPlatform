import { GraduationCap, Info } from "lucide-react"

export function InternOnboardingNotice({ compact = false }: { compact?: boolean }) {
  if (compact) {
    return (
      <div className="rounded-lg border border-primary/20 bg-primary/5 px-3.5 py-2.5 flex items-center gap-2.5 mb-5 text-xs text-muted-foreground">
        <Info className="size-4 text-primary shrink-0" />
        <p>
          <span className="font-semibold text-foreground">Internship onboarding:</span>{" "}
          completing these Instructor Onboarding steps is a required part of your SpacePoint internship onboarding.
        </p>
      </div>
    )
  }

  return (
    <div className="rounded-xl border border-primary/25 bg-primary/5 p-4 flex items-start gap-3 mb-6">
      <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary mt-0.5">
        <GraduationCap className="size-5" />
      </div>
      <div>
        <h4 className="text-sm font-semibold text-foreground">
          Instructor Onboarding Is Part of Your Internship Onboarding
        </h4>
        <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
          All SpacePoint interns complete the Instructor Onboarding pipeline as a required part of internship
          onboarding. Once you finish these steps and receive approval, you will be granted both Intern and
          Instructor access and receive your official internship letter.
        </p>
      </div>
    </div>
  )
}
