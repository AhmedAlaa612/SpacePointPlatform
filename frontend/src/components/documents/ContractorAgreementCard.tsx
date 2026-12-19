import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Download, FileSignature } from "lucide-react";
import {
  signMyContractorAgreementApi,
  updateMyContractorAgreementDetailsApi,
  type ContractorAgreement,
} from "@/api/contractorAgreements";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CityNameSelect } from "@/components/ui/CitySelect";
import { CountrySelect } from "@/components/ui/CountrySelect";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";
import { getErrorMessage } from "@/lib/utils";
import { SignaturePad } from "@/pages/instructors/components/SignaturePad";

export function ContractorAgreementCard({
  agreement,
}: {
  agreement: ContractorAgreement;
}) {
  const qc = useQueryClient();
  const toast = useToast();

  const [signingOpen, setSigningOpen] = useState(false);
  const [fullLegalName, setFullLegalName] = useState(agreement.full_legal_name || "");
  const [nationality, setNationality] = useState(agreement.nationality || "");
  const [idType, setIdType] = useState<"passport" | "emirates_id">(
    agreement.id_type || "passport",
  );
  const [idNumber, setIdNumber] = useState(agreement.id_number || "");
  const [residentialAddress, setResidentialAddress] = useState(
    agreement.residential_address || "",
  );
  const [country, setCountry] = useState(agreement.country || "");
  const [mobile, setMobile] = useState(agreement.mobile || "");
  const [photoConsent, setPhotoConsent] = useState<boolean>(
    agreement.photo_consent ?? true,
  );

  useEffect(() => {
    setFullLegalName(agreement.full_legal_name || "");
    setNationality(agreement.nationality || "");
    setIdType(agreement.id_type || "passport");
    setIdNumber(agreement.id_number || "");
    setResidentialAddress(agreement.residential_address || "");
    setCountry(agreement.country || "");
    setMobile(agreement.mobile || "");
    setPhotoConsent(agreement.photo_consent ?? true);
  }, [agreement]);

  const saveDetailsMut = useMutation({
    mutationFn: () =>
      updateMyContractorAgreementDetailsApi({
        full_legal_name: fullLegalName.trim(),
        nationality: nationality.trim(),
        id_type: idType,
        id_number: idNumber.trim(),
        residential_address: residentialAddress.trim(),
        country: country.trim(),
        mobile: mobile.trim(),
        photo_consent: photoConsent,
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["my-contractor-agreement"] });
      await qc.invalidateQueries({ queryKey: ["sales", "partner"] });
      toast.success("Agreement details updated and PDF refreshed");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const signMut = useMutation({
    mutationFn: (signatureData: string) => signMyContractorAgreementApi(signatureData),
    onSuccess: async () => {
      setSigningOpen(false);
      await qc.invalidateQueries({ queryKey: ["my-contractor-agreement"] });
      await qc.invalidateQueries({ queryKey: ["sales", "partner"] });
      toast.success("Independent Contractor Agreement signed");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const isUaeCountry = (val: string) => {
    const norm = val.trim().toLowerCase();
    return norm === "ae" || norm === "uae" || norm === "united arab emirates" || norm === "u.a.e.";
  };
  const showEmiratesId = !country || isUaeCountry(country);

  useEffect(() => {
    if (!showEmiratesId && idType === "emirates_id") {
      setIdType("passport");
    }
  }, [showEmiratesId, idType]);

  const isSigned = agreement.status === "signed";
  const requiredDocsComplete = agreement.required_docs_complete ?? true;
  const missingRequiredDocs = agreement.missing_required_docs ?? [];
  const canSign = agreement.details_complete && requiredDocsComplete;
  const pdfUrl = isSigned
    ? agreement.signed_pdf_url ?? agreement.unsigned_pdf_url
    : agreement.unsigned_pdf_url;

  return (
    <>
      <Card className="rounded-[10px]">
        <CardHeader className="pb-3 border-b border-border/50">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-sm font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-2">
              <FileSignature size={16} className="text-primary" />
              <span>Independent Contractor Agreement</span>
              <span className="text-xs font-mono text-foreground tabular-nums">
                {agreement.ref_number}
              </span>
            </CardTitle>
            {isSigned && (
              <span className="inline-flex items-center gap-1.5 rounded-[10px] border border-emerald-500/30 bg-transparent px-2.5 py-0.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 size={13} />
                <span>Signed</span>
              </span>
            )}
          </div>
        </CardHeader>

        <CardContent className="pt-4 flex flex-col gap-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-muted-foreground tabular-nums">
              {isSigned && agreement.signed_at
                ? `Signed on ${new Date(agreement.signed_at).toLocaleDateString()} | Effective ${agreement.effective_date}`
                : `Effective ${agreement.effective_date} — Complete your legal details below, preview the PDF, and sign to unlock lead actions.`}
            </div>
            <div className="flex flex-wrap gap-2">
              {pdfUrl && (
                <a href={pdfUrl} target="_blank" rel="noreferrer">
                  <Button size="sm" variant="outline" className="rounded-[10px]">
                    <Download size={14} className="mr-1.5" />
                    <span>{isSigned ? "Download Signed PDF" : "Preview Agreement PDF"}</span>
                  </Button>
                </a>
              )}
              {!isSigned && (
                <Button
                  size="sm"
                  disabled={!canSign}
                  onClick={() => setSigningOpen(true)}
                  className="rounded-[10px]"
                >
                  Sign Agreement
                </Button>
              )}
            </div>
          </div>

          {!isSigned && !requiredDocsComplete && missingRequiredDocs.length > 0 && (
            <div className="rounded-[10px] border border-amber-500/30 bg-amber-500/5 px-3.5 py-2.5 text-xs text-amber-700 dark:text-amber-300">
              Upload your required documents below to unlock signing:{" "}
              <span className="font-semibold">
                {missingRequiredDocs.join(", ")}
              </span>
            </div>
          )}

          {!isSigned && (
            <form
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                saveDetailsMut.mutate();
              }}
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 border-t border-border pt-4"
            >
              <label className="flex flex-col gap-1 text-xs font-semibold">
                <span>Full Legal Name</span>
                <input
                  required
                  value={fullLegalName}
                  onChange={(e) => setFullLegalName(e.target.value)}
                  className="h-9 px-3 rounded-[10px] border border-border bg-background text-sm font-normal"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-semibold">
                <span>Nationality</span>
                <CountrySelect
                  required
                  value={nationality}
                  onChange={setNationality}
                  placeholder="Select nationality..."
                  className="h-9 px-3 rounded-[10px] border border-border bg-background text-sm font-normal"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-semibold">
                <span>ID Document Type</span>
                <select
                  value={showEmiratesId ? idType : "passport"}
                  onChange={(e) => setIdType(e.target.value as "passport" | "emirates_id")}
                  className="h-9 px-3 rounded-[10px] border border-border bg-background text-sm font-normal"
                >
                  <option value="passport">Passport</option>
                  {showEmiratesId && <option value="emirates_id">Emirates ID</option>}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-xs font-semibold">
                <span>{showEmiratesId ? "Passport / Emirates ID Number" : "Passport Number"}</span>
                <input
                  required
                  value={idNumber}
                  onChange={(e) => setIdNumber(e.target.value)}
                  className="h-9 px-3 rounded-[10px] border border-border bg-background text-sm font-normal tabular-nums"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-semibold">
                <span>Country of Residence</span>
                <CountrySelect
                  required
                  value={country}
                  onChange={setCountry}
                  placeholder="Select country..."
                  className="h-9 px-3 rounded-[10px] border border-border bg-background text-sm font-normal"
                />
              </label>
              <div className="flex flex-col gap-1 text-xs font-semibold">
                <span>City</span>
                {country ? (
                  <CityNameSelect
                    required
                    country={country}
                    value={residentialAddress}
                    onChange={setResidentialAddress}
                    placeholder="Select city..."
                    className="h-9 px-3 rounded-[10px] border border-border bg-background text-sm font-normal"
                  />
                ) : (
                  <select
                    disabled
                    className="h-9 px-3 rounded-[10px] border border-border bg-background text-sm font-normal text-muted-foreground opacity-60"
                  >
                    <option>Select country first...</option>
                  </select>
                )}
              </div>
              <label className="flex flex-col gap-1 text-xs font-semibold">
                <span>Mobile Number (for notices)</span>
                <input
                  required
                  value={mobile}
                  onChange={(e) => setMobile(e.target.value)}
                  placeholder="+971..."
                  className="h-9 px-3 rounded-[10px] border border-border bg-background text-sm font-normal tabular-nums"
                />
              </label>
              <div className="sm:col-span-2 flex flex-col justify-end gap-1">
                <span className="text-xs font-semibold">
                  Marketing Photo &amp; Profile Consent (Section 6.2)
                </span>
                <span className="text-[11px] text-muted-foreground">
                  Allow SpacePoint to feature your name and photo in website or promotional materials.
                </span>
                <div className="flex items-center gap-4 h-8">
                  <label className="inline-flex items-center gap-1.5 text-sm cursor-pointer">
                    <input
                      type="radio"
                      checked={photoConsent === true}
                      onChange={() => setPhotoConsent(true)}
                      className="accent-primary"
                    />
                    <span>Yes</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-sm cursor-pointer">
                    <input
                      type="radio"
                      checked={photoConsent === false}
                      onChange={() => setPhotoConsent(false)}
                      className="accent-primary"
                    />
                    <span>No</span>
                  </label>
                </div>
              </div>
              <div className="sm:col-span-2 lg:col-span-3 flex justify-end gap-2 pt-1">
                <Button
                  type="submit"
                  size="sm"
                  variant="outline"
                  disabled={saveDetailsMut.isPending}
                  className="rounded-[10px]"
                >
                  {saveDetailsMut.isPending ? "Saving..." : "Save Details & Refresh PDF"}
                </Button>
              </div>
            </form>
          )}
        </CardContent>
      </Card>

      <Dialog open={signingOpen} onOpenChange={(open) => !open && setSigningOpen(false)}>
        <DialogContent className="sm:max-w-md rounded-[10px]">
          <DialogHeader>
            <DialogTitle>Sign Independent Contractor Agreement</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground mb-3">
            Agreement {agreement.ref_number} ({agreement.schedules.map((s) => `Schedule ${s}`).join(" & ")})
          </p>
          <SignaturePad onSign={(sig) => signMut.mutate(sig)} signing={signMut.isPending} />
        </DialogContent>
      </Dialog>
    </>
  );
}
