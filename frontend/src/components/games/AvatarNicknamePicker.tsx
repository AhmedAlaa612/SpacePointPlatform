import { useState } from "react"
import { useMutation } from "@tanstack/react-query"
import { isAxiosError } from "axios"
import { Pencil } from "lucide-react"
import { updateMyProfileApi } from "@/api/games_play"
import { MASCOT_BY_KEY, MASCOT_PRESETS } from "./avatarPresets"
import { AvatarBadge, MascotPortrait } from "./AvatarBadge"

function errorDetail(err: unknown, fallback: string): string {
  if (isAxiosError(err) && typeof err.response?.data?.detail === "string") return err.response.data.detail
  return fallback
}

/** Lobby-only nickname/mascot override for one game (D18) — mascots only,
 * floating cleanly with no circle frame. */
export function AvatarNicknamePicker({
  runId,
  nickname,
  avatar,
  onUpdated,
}: {
  runId: string
  nickname: string
  avatar: string | null
  onUpdated: (p: { nickname: string; avatar: string | null }) => void
}) {
  const [editing, setEditing] = useState(false)
  const [gender, setGender] = useState<"male" | "female">(
    () => (avatar && MASCOT_BY_KEY[avatar]?.gender) || "male",
  )
  const [draftNickname, setDraftNickname] = useState(nickname)
  const [draftAvatar, setDraftAvatar] = useState(avatar)
  const [error, setError] = useState("")

  const save = useMutation({
    mutationFn: () => updateMyProfileApi(runId, draftNickname.trim(), draftAvatar),
    onSuccess: (p) => {
      onUpdated({ nickname: p.nickname, avatar: p.avatar })
      setEditing(false)
      setError("")
    },
    onError: (e: unknown) => setError(errorDetail(e, "Couldn't save — try again")),
  })

  const visibleMascots = MASCOT_PRESETS.filter(
    (p) => p.gender === gender && p.form === "bust",
  )

  if (!editing) {
    return (
      <button
        type="button"
        onClick={() => {
          setDraftNickname(nickname)
          setDraftAvatar(avatar)
          if (avatar && MASCOT_BY_KEY[avatar]) {
            setGender(MASCOT_BY_KEY[avatar].gender)
          }
          setError("")
          setEditing(true)
        }}
        className="flex flex-col items-center gap-2 text-center cursor-pointer bg-transparent border-0"
      >
        <div className="relative">
          <AvatarBadge avatar={avatar} nickname={nickname} size={96} />
          <span className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-primary text-primary-foreground flex items-center justify-center">
            <Pencil size={12} />
          </span>
        </div>
        <div>
          <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide">Your callsign</p>
          <p className="font-display text-lg font-bold">{nickname}</p>
          <p className="text-xs text-muted-foreground mt-0.5">Tap your mascot to change it.</p>
        </div>
      </button>
    )
  }

  return (
    <div className="flex flex-col gap-3 items-center w-full max-w-sm">
      <AvatarBadge avatar={draftAvatar} nickname={draftNickname || nickname} size={96} />
      <input
        value={draftNickname}
        onChange={(e) => setDraftNickname(e.target.value)}
        maxLength={64}
        placeholder="Your callsign"
        className="w-full h-10 px-3 border border-border bg-card text-foreground rounded-[10px] text-sm text-center focus:outline-none focus:border-primary transition-colors"
      />

      <div className="flex gap-1.5 w-full">
        {(
          [
            ["male", "Male"],
            ["female", "Female"],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setGender(k)}
            className={`flex-1 h-8 rounded-[10px] text-xs font-semibold transition-colors cursor-pointer ${
              gender === k
                ? "bg-affair text-white"
                : "bg-card border border-border text-muted-foreground hover:text-foreground"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-4 gap-2 w-full max-h-64 overflow-y-auto p-1">
        {visibleMascots.map((p) => {
          const selected = draftAvatar === p.key
          return (
            <button
              key={p.key}
              type="button"
              onClick={() => setDraftAvatar(p.key)}
              title={p.label}
              className={`aspect-square rounded-[10px] p-0.5 cursor-pointer transition-colors overflow-hidden bg-transparent ${
                selected ? "border-2 border-primary bg-primary/10" : "border-2 border-transparent hover:bg-card/60"
              }`}
            >
              <MascotPortrait directions={p.directions} label={p.label} scale={p.scale} />
            </button>
          )
        })}
      </div>

      {error && <p className="text-xs text-destructive">{error}</p>}
      <div className="flex gap-2 w-full">
        <button
          type="button"
          onClick={() => setEditing(false)}
          className="flex-1 h-9 border border-border rounded-[10px] text-xs font-medium text-foreground hover:bg-muted transition-colors cursor-pointer"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={() => save.mutate()}
          disabled={save.isPending || !draftNickname.trim()}
          className="flex-1 h-9 bg-primary text-primary-foreground rounded-[10px] text-xs font-semibold hover:opacity-90 transition-colors disabled:opacity-50 cursor-pointer"
        >
          {save.isPending ? "Saving…" : "Save"}
        </button>
      </div>
    </div>
  )
}
