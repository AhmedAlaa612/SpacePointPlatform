import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { applyBdPartnerApi, getMyOnboardingApi } from "@/api/sales";
import { tokens } from "@/api/client";
import { useAuth } from "@/context/AuthContext";
import { PageHeader, Spinner } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";
import { getErrorMessage } from "@/lib/utils";
import { OnboardingPlayer } from "./OnboardingPlayer";

export default function PartnerOnboarding() {
  const { user, refreshMe, setActiveRole } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const qc = useQueryClient();

  const [applyForm, setApplyForm] = useState({
    full_name: "",
    email: "",
    password: "",
    phone: "",
    country: "UAE",
    bio_notes: "",
  });

  const onboardingQuery = useQuery({
    queryKey: ["sales", "onboarding", "me"],
    queryFn: getMyOnboardingApi,
    enabled: Boolean(user && tokens.access),
  });

  const applyMut = useMutation({
    mutationFn: () => applyBdPartnerApi(applyForm),
    onSuccess: async (res) => {
      if (res.tokens) {
        tokens.set(res.tokens);
        await refreshMe();
      }
      await qc.invalidateQueries({ queryKey: ["sales", "onboarding", "me"] });
      toast.success("Onboarding started");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  if (!user) {
    return (
      <div className="min-h-screen bg-background text-foreground py-12 px-4">
        <div className="max-w-2xl mx-auto">
          <PageHeader title="Apply as BD Partner" />
          <form
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              applyMut.mutate();
            }}
            className="grid grid-cols-1 sm:grid-cols-2 gap-4"
          >
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              <span>Full Name</span>
              <input
                required
                value={applyForm.full_name}
                onChange={(e) => setApplyForm({ ...applyForm, full_name: e.target.value })}
                className="h-10 px-3 rounded-[10px] border border-border bg-card text-foreground"
              />
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              <span>Email</span>
              <input
                required
                type="email"
                value={applyForm.email}
                onChange={(e) => setApplyForm({ ...applyForm, email: e.target.value })}
                className="h-10 px-3 rounded-[10px] border border-border bg-card text-foreground"
              />
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              <span>Password</span>
              <input
                required
                type="password"
                minLength={6}
                value={applyForm.password}
                onChange={(e) => setApplyForm({ ...applyForm, password: e.target.value })}
                className="h-10 px-3 rounded-[10px] border border-border bg-card text-foreground"
              />
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              <span>Phone</span>
              <input
                value={applyForm.phone}
                onChange={(e) => setApplyForm({ ...applyForm, phone: e.target.value })}
                className="h-10 px-3 rounded-[10px] border border-border bg-card text-foreground"
              />
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-medium sm:col-span-2">
              <span>Country</span>
              <input
                required
                value={applyForm.country}
                onChange={(e) => setApplyForm({ ...applyForm, country: e.target.value })}
                className="h-10 px-3 rounded-[10px] border border-border bg-card text-foreground"
              />
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-medium sm:col-span-2">
              <span>Background &amp; Network Summary</span>
              <textarea
                rows={3}
                value={applyForm.bio_notes}
                onChange={(e) => setApplyForm({ ...applyForm, bio_notes: e.target.value })}
                className="p-3 rounded-[10px] border border-border bg-card text-foreground"
              />
            </label>
            <div className="sm:col-span-2 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => navigate({ to: "/login" })}
                className="h-10 px-4 rounded-[10px] border border-border bg-card text-sm font-semibold cursor-pointer"
              >
                Sign In Instead
              </button>
              <button
                type="submit"
                disabled={applyMut.isPending}
                className="h-10 px-5 rounded-[10px] bg-primary text-primary-foreground text-sm font-semibold cursor-pointer disabled:opacity-50"
              >
                Start Onboarding
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  if (onboardingQuery.isLoading || !onboardingQuery.data) {
    return <Spinner />;
  }

  return (
    <OnboardingPlayer
      onboarding={onboardingQuery.data}
      onNavigatePartnerPortal={() => {
        setActiveRole("bd_partner");
        navigate({ to: "/partners" });
      }}
      onNavigateDocuments={() => {
        setActiveRole("bd_partner");
        navigate({ to: "/partners/documents" });
      }}
    />
  );
}
