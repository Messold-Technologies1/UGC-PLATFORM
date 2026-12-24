"use client";

import Image from "next/image";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useBuyerWorkspaceBase } from "@/features/auth/hooks/use-buyer-workspace-base";
import { remapBuyerHref } from "@/features/auth/lib/buyer-workspace-path";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Smartphone,
  MessageSquare,
  Megaphone,
  Box,
  FileText,
  Pen,
  FileEdit,
  Loader2,
  Sparkles,
  Video,
  X,
  Plus,
  ImageIcon,
  Upload,
  MapPin,
  Truck,
  Undo2,
  type LucideIcon,
} from "lucide-react";
import { useMutation } from "@tanstack/react-query";
import { useForm, useWatch, type UseFormReturn } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { toast } from "sonner";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Spinner } from "@/components/ui/spinner";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useCreateBriefMutation } from "@/features/briefs/hooks/use-create-brief-mutation";
import { useStreamBriefScript } from "@/features/briefs/hooks/use-stream-brief-script";
import { useUpdateBriefMutation } from "@/features/briefs/hooks/use-update-brief-mutation";
import { useReviseBriefForOrderMutation } from "@/features/briefs/hooks/use-revise-brief-for-order-mutation";
import { useGetBriefQuery } from "@/features/briefs/hooks/use-get-brief-query";
import { useActiveBrand } from "@/providers/active-brand-provider";
import { useAgencyProfileMeQuery } from "@/features/agency/hooks/use-agency-profile-me-query";
import { useSubmitBriefMutation } from "@/features/orders/hooks/use-submit-brief-mutation";
import { useGetBrandOrderDetailsQuery } from "@/features/orders/hooks/use-get-brand-order-details-query";
import { useBuyTravelAddOn } from "@/features/payments/hooks/use-buy-travel-add-on";
import { useBrandProfileStateQuery } from "@/features/brands/hooks/use-brand-profile-state-query";
import { BrandPronunciationAudioField } from "@/features/brands/components/brand-pronunciation-audio-field";
import {
  presignBrandPronunciationUpload,
  putBlobToPresignedUrl,
} from "@/features/brands/api/presign-brand-pronunciation-upload";
import {
  presignBriefProductImageUpload,
  putProductImageToPresignedUrl,
} from "@/features/briefs/api/presign-brief-product-image-upload";
import type {
  Brief,
  BriefContentType,
  BriefDurationBucket,
  BriefFieldOptionsResponse,
  BriefShootLocationKind,
  BriefToneStyle,
  CreateBriefPayload,
} from "@/features/briefs/api/types";
import { getBriefOfferLabels } from "@/features/briefs/lib/brief-offer-labels";
import { useBriefFieldOptionsQuery } from "@/features/briefs/hooks/use-brief-field-options-query";

import { PaymentSuccessBanner } from "@/features/briefs/components/payment-success-banner";
import { BriefTypePicker } from "@/features/briefs/components/brief-type-picker";
import {
  ExistingBriefsSidebar,
  BriefsDrawerButton,
} from "@/features/briefs/components/existing-briefs-sidebar";
import { SubmitBriefToOrdersDialog } from "@/features/briefs/components/submit-brief-to-orders-dialog";
const shootLocationKinds = [
  "CREATOR_OWN_SETUP",
  "OUTDOOR_PUBLIC_LOCATION",
  "BRAND_SELECTED_LOCATION",
  "CREATOR_DECIDES",
] as const;

const durationBuckets = [
  "SEC_0_15",
  "SEC_15_30",
  "SEC_30_45",
  "SEC_45_60",
  "SEC_60_100",
  "NOT_SURE",
] as const;

const contentTypes = [
  "TALKING_VIDEO",
  "PRODUCT_DEMO",
  "TESTIMONIAL",
  "AESTHETIC_REEL",
  "UGC_AD",
  "CREATOR_DECIDES",
] as const;

const toneStyles = [
  "FUNNY",
  "EMOTIONAL",
  "PREMIUM",
  "CASUAL",
  "TRENDY",
  "CREATOR_DECIDES",
] as const;

const fallbackBriefFieldOptions: BriefFieldOptionsResponse = {
  shootLocationKinds: [...shootLocationKinds],
  durationBuckets: [...durationBuckets],
  contentTypes: [...contentTypes],
  toneStyles: [...toneStyles],
};

const productImageAccept = "image/jpeg,image/png,image/webp";
const supportedProductImageTypes = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

const contentTypeLabels: Record<BriefContentType, string> = {
  TALKING_VIDEO: "Talking Video",
  PRODUCT_DEMO: "Product Demo",
  TESTIMONIAL: "Testimonial / Review",
  AESTHETIC_REEL: "Aesthetic Reel",
  UGC_AD: "UGC Ad",
  CREATOR_DECIDES: "Creator Decides",
};

const durationBucketLabels: Record<BriefDurationBucket, string> = {
  SEC_0_15: "0 - 15 Seconds",
  SEC_15_30: "15 - 30 Seconds",
  SEC_30_45: "30 - 45 Seconds",
  SEC_45_60: "45 - 60 Seconds",
  SEC_60_100: "60 - 100 Seconds",
  NOT_SURE: "Not sure / Creator decides",
};

const shootLocationKindLabels: Record<BriefShootLocationKind, string> = {
  CREATOR_OWN_SETUP: "Creator's Own Setup",
  OUTDOOR_PUBLIC_LOCATION: "Outdoor / Public Location",
  BRAND_SELECTED_LOCATION: "Brand Selected Location",
  CREATOR_DECIDES: "Creator Decides",
};

const toneStyleLabels: Record<BriefToneStyle, string> = {
  FUNNY: "Funny",
  EMOTIONAL: "Emotional",
  PREMIUM: "Premium",
  CASUAL: "Casual",
  TRENDY: "Trendy",
  CREATOR_DECIDES: "Creator Decides",
};

const contentTypeIcons: Record<BriefContentType, LucideIcon> = {
  TALKING_VIDEO: Smartphone,
  PRODUCT_DEMO: Box,
  TESTIMONIAL: MessageSquare,
  AESTHETIC_REEL: Sparkles,
  UGC_AD: Megaphone,
  CREATOR_DECIDES: Video,
};

const scriptOptionValues = [
  "BRAND_PROVIDED",
  "CREATOR_WRITES",
  "AI_ASSISTED",
] as const;

type ScriptOptionValue = (typeof scriptOptionValues)[number];

function humanizeEnumValue(value: string) {
  return value
    .split("_")
    .map((word) => word.charAt(0) + word.slice(1).toLowerCase())
    .join(" ");
}

function getOptionLabel<TValue extends string>(
  labels: Partial<Record<TValue, string>>,
  value: TValue,
) {
  return labels[value] ?? humanizeEnumValue(value);
}

function optionalUrl(label: string) {
  return z
    .string()
    .trim()
    .optional()
    .or(z.literal(""))
    .refine((value) => !value || z.url().safeParse(value).success, {
      message: `${label} must be a valid URL`,
    });
}

function buildCreateBriefSchema(requireBrandName: boolean) {
  return z
    .object({
      brandName: z.string().trim().optional(),
      industry: z.string().trim().optional(),
    brandLogoUrl: optionalUrl("Brand logo URL"),
    brandPronunciationAudioKey: z.string().trim().optional(),
    brandPronunciationAudioUrl: optionalUrl("Pronunciation audio URL"),
    productName: z.string().trim().min(1, "Name is required"),
    productDescription: z
      .string()
      .trim()
      .min(1, "Description is required"),
    productPageUrl: optionalUrl("Page URL"),
    productImageKey: z.string().trim().optional(),
    productImageUrl: optionalUrl("Image URL"),
    isProduct: z.boolean().optional(),
    willShipPhysicalProductToCreator: z.boolean().optional(),
    wantsPhysicalProductReturned: z.boolean().optional(),
    shootLocationKind: z.enum(shootLocationKinds).optional(),
    shootLocationAddress: z.string().trim().optional(),
    durationBucket: z.enum(durationBuckets).optional(),
    contentType: z
      .array(z.enum(contentTypes))
      .min(1, "Select at least one content type"),
    toneStyle: z.array(z.enum(toneStyles)).min(1, "Select at least one tone"),
    keyNoteToInclude: z
      .string()
      .trim()
      .min(1, "Key points are required")
      .max(10_000, "Key points must be 10,000 characters or fewer"),
    ctaNote: z
      .string()
      .trim()
      .min(1, "Call to action is required")
      .max(10_000, "Call to action must be 10,000 characters or fewer"),
    referenceLinks: z
      .string()
      .optional()
      .superRefine((value, ctx) => {
        if (!value) return;

        const invalidLink = value
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter(Boolean)
          .find((line) => !z.url().safeParse(line).success);

        if (invalidLink) {
          ctx.addIssue({
            code: "custom",
            message: "Each reference link must be a valid URL",
          });
        }
      }),
    scriptOption: z.enum(scriptOptionValues),
    scriptText: z
      .string()
      .trim()
      .max(10_000, "Script must be 10,000 characters or fewer")
      .optional(),
    finalNotes: z.string().trim().optional(),
  })
  .superRefine((values, ctx) => {
    if (requireBrandName && !values.brandName?.trim()) {
      ctx.addIssue({
        code: "custom",
        path: ["brandName"],
        message: "Brand name is required",
      });
    }

    const isProduct = values.isProduct ?? true;

    if (isProduct && !values.productImageKey?.trim()) {
      ctx.addIssue({
        code: "custom",
        path: ["productImageKey"],
        message: "Product image is required for product briefs",
      });
    }

    if (
      (values.shootLocationKind === "BRAND_SELECTED_LOCATION" ||
        values.shootLocationKind === "OUTDOOR_PUBLIC_LOCATION") &&
      !values.shootLocationAddress?.trim()
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["shootLocationAddress"],
        message: "Location address is required",
      });
    }
  });
}

type CreateBriefValues = z.infer<ReturnType<typeof buildCreateBriefSchema>>;

const createBriefDefaultValues: CreateBriefValues = {
  brandName: "",
  industry: "",
  brandLogoUrl: "",
  brandPronunciationAudioKey: "",
  brandPronunciationAudioUrl: "",
  productName: "",
  productDescription: "",
  productPageUrl: "",
  productImageKey: "",
  productImageUrl: "",
  isProduct: true,
  willShipPhysicalProductToCreator: false,
  wantsPhysicalProductReturned: false,
  shootLocationAddress: "",
  contentType: [],
  toneStyle: [],
  keyNoteToInclude: "",
  ctaNote: "",
  referenceLinks: "",
  scriptOption: "CREATOR_WRITES",
  scriptText: "",
  finalNotes: "",
};

function optionalString(value: string | undefined) {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

const BRIEF_FIELD_ERROR_ORDER = [
  "brandName",
  "productName",
  "productDescription",
  "productImageKey",
  "productImageUrl",
  "productPageUrl",
  "brandLogoUrl",
  "contentType",
  "toneStyle",
  "shootLocationKind",
  "shootLocationAddress",
  "durationBucket",
  "keyNoteToInclude",
  "ctaNote",
  "referenceLinks",
  "scriptText",
  "scriptOption",
  "willShipPhysicalProductToCreator",
  "wantsPhysicalProductReturned",
  "finalNotes",
] as const;

function briefFieldErrorLabel(
  field: string,
  offerLabels: ReturnType<typeof getBriefOfferLabels>,
): string {
  switch (field) {
    case "brandName":
      return "Brand name";
    case "productName":
      return offerLabels.name;
    case "productDescription":
      return offerLabels.description;
    case "productImageKey":
    case "productImageUrl":
      return offerLabels.image;
    case "productPageUrl":
      return offerLabels.pageUrl;
    case "brandLogoUrl":
      return "Brand logo URL";
    case "contentType":
      return "Content type";
    case "toneStyle":
      return "Tone";
    case "shootLocationKind":
      return "Shoot location";
    case "shootLocationAddress":
      return "Location address";
    case "durationBucket":
      return "Duration";
    case "keyNoteToInclude":
      return "Key points";
    case "ctaNote":
      return "Call to action";
    case "referenceLinks":
      return "Reference links";
    case "scriptText":
      return "Script";
    case "scriptOption":
      return "Script option";
    case "willShipPhysicalProductToCreator":
      return "Ship physical product";
    case "wantsPhysicalProductReturned":
      return "Want product returned";
    case "finalNotes":
      return "Do's and don'ts";
    default:
      return field;
  }
}

function listMissingBriefFieldLabels(
  errors: Record<string, unknown>,
  offerLabels: ReturnType<typeof getBriefOfferLabels>,
): string[] {
  const keys = Object.keys(errors);
  const ordered = BRIEF_FIELD_ERROR_ORDER.filter((key) => key in errors);
  const extras = keys.filter(
    (key) => !(BRIEF_FIELD_ERROR_ORDER as readonly string[]).includes(key),
  );
  const labels = [...ordered, ...extras].map((key) =>
    briefFieldErrorLabel(key, offerLabels),
  );
  // Product image can error on both key and url — keep one label.
  return [...new Set(labels)];
}

function toReferenceLinks(value: string | undefined) {
  return (value ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function toCreateBriefPayload(
  values: CreateBriefValues,
  options: {
    includeBrandName: boolean;
    fallbackBrandName?: string;
  },
): CreateBriefPayload {
  const referenceLinks = toReferenceLinks(values.referenceLinks);
  const scriptText = optionalString(values.scriptText);
  const isProduct = values.isProduct ?? true;
  const shipsPhysical =
    isProduct && (values.willShipPhysicalProductToCreator ?? false);
  const wantsReturned =
    shipsPhysical && (values.wantsPhysicalProductReturned ?? false);
  const productImageKey = values.productImageKey?.trim();
  const brandName =
    optionalString(values.brandName) ?? optionalString(options.fallbackBrandName);

  return {
    ...(options.includeBrandName && brandName ? { brandName } : {}),
    industry: optionalString(values.industry),
    brandLogoUrl: optionalString(values.brandLogoUrl),
    brandPronunciationAudioKey: optionalString(
      values.brandPronunciationAudioKey,
    ),
    brandPronunciationAudioUrl: optionalString(
      values.brandPronunciationAudioUrl,
    ),
    productName: optionalString(values.productName),
    productDescription: optionalString(values.productDescription),
    productPageUrl: optionalString(values.productPageUrl),
    isProduct,
    ...(isProduct && productImageKey ? { productImageKey } : {}),
    willShipPhysicalProductToCreator: shipsPhysical,
    wantsPhysicalProductReturned: wantsReturned,
    shootLocationKind: values.shootLocationKind as
      | BriefShootLocationKind
      | undefined,
    shootLocationAddress: optionalString(values.shootLocationAddress),
    durationBucket: values.durationBucket as BriefDurationBucket | undefined,
    contentType:
      values.contentType && values.contentType.length > 0
        ? (values.contentType as BriefContentType[])
        : undefined,
    toneStyle:
      values.toneStyle && values.toneStyle.length > 0
        ? (values.toneStyle as BriefToneStyle[])
        : undefined,
    keyNoteToInclude: optionalString(values.keyNoteToInclude),
    ctaNote: optionalString(values.ctaNote),
    referenceLinks: referenceLinks.length > 0 ? referenceLinks : undefined,
    script: {
      mode: values.scriptOption,
      label: getScriptOptionLabel(values.scriptOption),
      ...(scriptText ? { text: scriptText } : {}),
    },
    finalNotes: optionalString(values.finalNotes),
  };
}

/**
 * Who the brief says it is for.
 *
 * An agency used to type this, picking from brands it had briefed before.
 * That stopped being true when partner links arrived: the server now derives
 * the name from the workspace — the brand's own name inside a brand
 * workspace, the agency's own name outside one — and ignores whatever the
 * client sends. The field is read-only here so the screen agrees with what
 * is actually stored, instead of inviting an answer that is discarded.
 *
 * A brand still types its name on its first brief, which is the one case
 * where the profile has nothing to derive from.
 */
function BriefBrandNameFields({
  isAgencyBriefAuthor,
  needsBrandName,
  effectiveBrandName,
  form,
}: Readonly<{
  isAgencyBriefAuthor: boolean;
  needsBrandName: boolean;
  effectiveBrandName: string;
  form: UseFormReturn<CreateBriefValues>;
}>) {
  if (needsBrandName) {
    return (
      <div className="space-y-2 min-w-0">
        <Label
          htmlFor="brandName"
          className="text-xs font-semibold text-foreground/80"
        >
          Brand Name <span className="text-destructive">*</span>
        </Label>
        <Input
          id="brandName"
          placeholder="GlowUp Skincare"
          className="rounded-lg bg-white"
          {...form.register("brandName")}
        />
        <p className="text-[11px] text-muted-foreground">
          Saved on your brand profile for future briefs.
        </p>
        {form.formState.errors.brandName ? (
          <p className="text-[11px] text-destructive mt-1">
            {form.formState.errors.brandName.message}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <div className="space-y-2 min-w-0">
      <Label
        htmlFor="brandName"
        className="text-xs font-semibold text-foreground/80"
      >
        Brand Name
      </Label>
      <Input
        id="brandName"
        value={effectiveBrandName}
        readOnly
        className="rounded-lg bg-muted/40"
      />
      {isAgencyBriefAuthor ? (
        <p className="text-[11px] text-muted-foreground">
          Taken from the workspace you are in. Switch workspace from the
          account menu to brief for another brand.
        </p>
      ) : null}
    </div>
  );
}

/**
 * The AI branch of the script step: a generate button, then three takes to
 * pick from.
 *
 * Deliberately a chooser and not a replace-what-you-have: picking copies the
 * script into the editable field below, where the brand owns it. The options
 * stay on screen afterwards so a pick can be changed, and so pressing
 * Generate again is visibly a new set rather than an edit of the old one.
 */
function AiScriptGenerator({
  isStreaming,
  isComplete,
  scripts,
  onGenerate,
  onPick,
  currentScript,
}: {
  isStreaming: boolean;
  /** The final frame landed, so a card is a whole script and safe to pick. */
  isComplete: boolean;
  scripts: string[];
  onGenerate: () => void;
  onPick: (script: string) => void;
  /** What is in the script field now, to mark the option it came from. */
  currentScript: string;
}) {
  const hasScript = currentScript.trim().length > 0;
  const hasOptions = scripts.length > 0;

  return (
    <div className="space-y-3 rounded-lg border border-dashed border-border bg-muted/20 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">
          {isStreaming
            ? "Writing three takes on your brief…"
            : hasOptions
              ? "Pick one to edit, or generate a new set."
              : "Writes three options from the brief above. You can edit whichever you pick."}
        </p>
        <Button
          type="button"
          variant={hasOptions ? "outline" : "default"}
          size="sm"
          onClick={onGenerate}
          disabled={isStreaming}
        >
          {isStreaming ? (
            <Loader2 className="mr-1.5 size-4 animate-spin" />
          ) : (
            <Sparkles className="mr-1.5 size-4" />
          )}
          {isStreaming
            ? "Writing…"
            : hasOptions
              ? "Generate again"
              : "Generate 3 scripts"}
        </Button>
      </div>

      {hasOptions && (
        <div className="grid gap-3 lg:grid-cols-3">
          {scripts.map((script, index) => {
            // Compared against the field rather than tracked as an index, so
            // editing the script past recognition drops the mark instead of
            // claiming the brand is still using an option they have rewritten.
            const isPicked = isComplete && script === currentScript;
            // Mid-stream a card holds a fragment, not a script. Picking one
            // would copy half a sentence into the field and look like a bug.
            const pickable = isComplete;
            return (
              <button
                key={index}
                type="button"
                onClick={() => pickable && onPick(script)}
                disabled={!pickable}
                aria-busy={!isComplete}
                className={cn(
                  "group flex h-full flex-col gap-2 rounded-lg border p-3 text-left transition",
                  pickable && "hover:shadow-sm",
                  isPicked
                    ? "border-primary bg-primary/5"
                    : "border-border bg-white dark:bg-card",
                  pickable && !isPicked && "hover:border-primary/50",
                  !pickable && "cursor-default",
                )}
              >
                <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
                  Option {index + 1}
                  {isPicked && (
                    <Check className="size-3.5 text-primary" aria-hidden />
                  )}
                </span>
                {/* Not clamped while streaming: a card that grows and then
                    snaps to ten lines at the end reads as a glitch. */}
                <span
                  className={cn(
                    "whitespace-pre-wrap text-xs leading-relaxed text-foreground/80",
                    isComplete && "line-clamp-[10]",
                  )}
                >
                  {script}
                  {isStreaming && (
                    <span className="ml-0.5 inline-block h-3 w-1.5 animate-pulse bg-foreground/40 align-middle" />
                  )}
                </span>
                <span className="mt-auto pt-1 text-[11px] font-semibold text-primary">
                  {!isComplete
                    ? "\u00a0"
                    : isPicked
                      ? "In the script field"
                      : hasScript
                        ? "Use this one instead"
                        : "Use this one"}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function getScriptOptionLabel(value: ScriptOptionValue) {
  switch (value) {
    case "BRAND_PROVIDED":
      return "I will provide the script";
    case "AI_ASSISTED":
      return "AI helps generate script";
    case "CREATOR_WRITES":
    default:
      return "Creator writes script";
  }
}

/**
 * Shoot locations that put the creator on the road, so the order has to carry
 * the creator's travel add-on. Mirrors TRAVEL_REQUIRING_SHOOT_LOCATIONS on the
 * server, which is what actually enforces it at brief submit.
 */
const TRAVEL_REQUIRING_SHOOT_LOCATIONS: BriefShootLocationKind[] = [
  "OUTDOOR_PUBLIC_LOCATION",
  "BRAND_SELECTED_LOCATION",
];

function formatMoneyPaise(paise: number, currency = "INR") {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: currency || "INR",
    maximumFractionDigits: 0,
  }).format(paise / 100);
}

function CreateBriefPageContent() {
  const router = useRouter();
  const workspaceBase = useBuyerWorkspaceBase();
  const searchParams = useSearchParams();
  const orderId = searchParams.get("orderId");
  const isFromOrder = !!orderId;
  const editBriefId = searchParams.get("briefId");
  const isEditMode = !!editBriefId;
  const draftStorageKey = `brief-create-draft:${
    editBriefId ? `edit-${editBriefId}` : orderId ?? "standalone"
  }`;
  const productImageInputRef = useRef<HTMLInputElement | null>(null);
  const originalProductImageKeyRef = useRef<string | null>(null);
  const prefilledEditIdRef = useRef<string | null>(null);

  const { data: editBrief } = useGetBriefQuery(editBriefId ?? "", {
    enabled: isEditMode,
  });

  const { data: orderDetailsData, isLoading: isOrderLoading } =
    useGetBrandOrderDetailsQuery(orderId ?? "", {
      enabled: isFromOrder,
    });
  const orderData = orderDetailsData?.order;
  const creatorData = orderDetailsData?.creator;
  const creatorName = creatorData?.displayName;
  const { data: briefFieldOptions } = useBriefFieldOptionsQuery({
    staleTime: 60 * 60 * 1000,
  });
  const fieldOptions = briefFieldOptions ?? fallbackBriefFieldOptions;

  const { data: brandProfileState } = useBrandProfileStateQuery({
    retry: false,
    staleTime: 5 * 60 * 1000,
  });
  const isAgencyBriefAuthor = workspaceBase === "/agency";
  const { activeBrandProfileId } = useActiveBrand();
  const { data: agencyProfile } = useAgencyProfileMeQuery({
    enabled: isAgencyBriefAuthor,
  });
  const profileBrandName =
    brandProfileState?.kind === "ready"
      ? brandProfileState.profile.brandName?.trim() ?? ""
      : "";

  /**
   * Which name the brief carries, matching what the server will store.
   *
   * Inside a brand workspace — the brand's own, whether the brand is signed
   * in or an agency is working on its behalf. `GET /brands/profile/me` is
   * brand-context aware, so `profileBrandName` is already that brand's.
   *
   * Outside one, an agency's brief carries the AGENCY's name: client brands
   * are no longer free text, they register and connect by partner ID. The
   * server derives both cases and discards anything else the client sends,
   * so the field is shown rather than asked for.
   */
  const actingAsBrand = isAgencyBriefAuthor && Boolean(activeBrandProfileId);
  const agencyOwnName = agencyProfile?.name?.trim() ?? "";
  const effectiveBrandName =
    isAgencyBriefAuthor && !actingAsBrand ? agencyOwnName : profileBrandName;

  // Only a brand on its first brief has to supply one; for an agency there is
  // nothing to ask, so requiring it would block a form the server would have
  // accepted.
  const needsBrandName = !isAgencyBriefAuthor && !effectiveBrandName;

  const createBriefSchema = useMemo(
    () => buildCreateBriefSchema(needsBrandName),
    [needsBrandName],
  );

  const form = useForm<CreateBriefValues>({
    resolver: zodResolver(createBriefSchema),
    defaultValues: createBriefDefaultValues,
    mode: "onTouched",
  });
  const uploadPronunciationMutation = useMutation({
    mutationKey: ["briefs", "pronunciation-upload"],
    mutationFn: async (blob: Blob) => {
      const presign = await presignBrandPronunciationUpload({
        contentType: blob.type || "audio/webm",
        contentLength: blob.size,
      });
      await putBlobToPresignedUrl(blob, presign);
      return presign;
    },
    onSuccess: (presign) => {
      form.setValue("brandPronunciationAudioKey", presign.key, {
        shouldDirty: true,
        shouldValidate: true,
      });
      form.setValue("brandPronunciationAudioUrl", presign.cdnUrl, {
        shouldDirty: true,
        shouldValidate: true,
      });
      toast.success("Pronunciation audio added");
    },
    onError: () => {
      toast.error("Could not upload pronunciation audio. Try again.");
    },
  });
  const uploadProductImageMutation = useMutation({
    mutationKey: ["briefs", "product-image-upload"],
    mutationFn: async (file: File) => {
      const presign = await presignBriefProductImageUpload({
        contentType: file.type,
        contentLength: file.size,
      });
      await putProductImageToPresignedUrl(file, presign);
      return presign;
    },
    onSuccess: (presign) => {
      form.setValue("productImageKey", presign.key, {
        shouldDirty: true,
        shouldValidate: true,
      });
      form.setValue("productImageUrl", presign.cdnUrl, {
        shouldDirty: true,
        shouldValidate: true,
      });
      toast.success("Product image added");
    },
    onError: () => {
      toast.error("Could not upload product image. Try again.");
    },
  });
  const [savedBriefId, setSavedBriefId] = useState<string | null>(null);
  const [submitDialogBriefId, setSubmitDialogBriefId] = useState<string | null>(
    null,
  );

  const createBriefMutation = useCreateBriefMutation({
    onSuccess: (result) => {
      if (typeof window !== "undefined") {
        window.localStorage.removeItem(draftStorageKey);
      }

      if (isFromOrder) {
        setSavedBriefId(result.id);
        return;
      }

      router.push(remapBuyerHref(`/brand/briefs/${result.id}`, workspaceBase));
    },
  });

  const updateBriefMutation = useUpdateBriefMutation({
    onSuccess: (updated) => {
      if (typeof window !== "undefined") {
        window.localStorage.removeItem(draftStorageKey);
      }
      router.push(remapBuyerHref(`/brand/briefs/${updated.id}`, workspaceBase));
    },
  });

  const submitBriefMutation = useSubmitBriefMutation({
    onSuccess: () => {
      router.push(remapBuyerHref(`/brand/orders/${orderId}`, workspaceBase));
    },
  });

  const reviseBriefMutation = useReviseBriefForOrderMutation({
    onSuccess: () => {
      if (typeof window !== "undefined") {
        window.localStorage.removeItem(draftStorageKey);
      }
      router.push(remapBuyerHref(`/brand/orders/${orderId}`, workspaceBase));
    },
  });

  const handleSubmitBrief = () => {
    if (!orderId || !savedBriefId) return;
    // The server enforces this too (every path into an order goes through it);
    // stopping here just saves the brand a round trip and a red toast.
    if (travelBlocksBriefSubmit) {
      toast.error("Add the travel add-on first", {
        description:
          "This brief asks for an on-location shoot, so the order needs the creator's travel add-on.",
      });
      return;
    }
    submitBriefMutation.mutate({ orderId, briefId: savedBriefId });
  };

  const watchShootLocation = useWatch({
    control: form.control,
    name: "shootLocationKind",
  });

  // On-location shoot gate. Shoot location is picked here, long after checkout,
  // so a brand that skipped the creator's travel add-on is asking for a trip it
  // never paid for. They buy it inline (Razorpay, same as any add-on) and the
  // brief submit stays blocked until the webhook lands it on the order. A
  // creator who doesn't offer travel at all is a warning, not a block — there's
  // nothing to buy, and they may still reject the brief.
  const needsTravelAddOn =
    !!watchShootLocation &&
    TRAVEL_REQUIRING_SHOOT_LOCATIONS.includes(watchShootLocation);
  const travelUnitPaise = orderData?.travelAddOnUnitPaise ?? null;
  const creatorOffersTravel = travelUnitPaise != null;
  const travelAlreadyOnOrder = !!orderData?.travelAddOnPurchased;
  const canBuyTravelNow = !!orderData?.travelAddOnAvailable;
  const travelBlocksBriefSubmit =
    isFromOrder &&
    needsTravelAddOn &&
    creatorOffersTravel &&
    !travelAlreadyOnOrder;
  const { isProcessing: isBuyingTravel, buyTravelAddOn } = useBuyTravelAddOn(
    orderId ?? "",
  );

  // Saving scrolls the brand to the bottom "Brief saved" card, which is where
  // they learn the submit is blocked — but the button that unblocks it is back
  // up by the shoot location. Carry them to it instead, once per save so we
  // don't yank the page while they're still editing.
  const travelBannerRef = useRef<HTMLDivElement | null>(null);
  const travelScrolledForBriefRef = useRef<string | null>(null);
  useEffect(() => {
    if (!savedBriefId || !travelBlocksBriefSubmit) return;
    if (travelScrolledForBriefRef.current === savedBriefId) return;
    travelScrolledForBriefRef.current = savedBriefId;
    travelBannerRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "center",
    });
  }, [savedBriefId, travelBlocksBriefSubmit]);

  // Paying for travel clears the block without a reload — the purchase polls
  // the order, and the realtime event refreshes it the moment the webhook
  // lands, so the banner turns green and the submit enables on its own. Both of
  // those happen off-screen though: the brand is looking at the banner, and
  // what they need next is the submit, further down. Carry them to it.
  const submitSectionRef = useRef<HTMLDivElement | null>(null);
  const formActionsRef = useRef<HTMLDivElement | null>(null);
  const travelPurchaseStartedRef = useRef(false);
  const travelWasCoveredRef = useRef(travelAlreadyOnOrder);
  useEffect(() => {
    const wasCovered = travelWasCoveredRef.current;
    travelWasCoveredRef.current = travelAlreadyOnOrder;
    // Only on the transition, and only for a purchase made here — an order that
    // simply loads with travel on it must not yank the page.
    if (wasCovered || !travelAlreadyOnOrder) return;
    if (!travelPurchaseStartedRef.current) return;
    travelPurchaseStartedRef.current = false;
    // The submit card exists only once the brief is saved; before that, the
    // next step is the "Create brief" button in the form's action bar.
    const target = submitSectionRef.current ?? formActionsRef.current;
    target?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [travelAlreadyOnOrder]);

  const handleBuyTravelAddOn = () => {
    travelPurchaseStartedRef.current = true;
    void buyTravelAddOn();
  };
  const watchWillShip = useWatch({
    control: form.control,
    name: "willShipPhysicalProductToCreator",
  });
  const watchWantsReturned = useWatch({
    control: form.control,
    name: "wantsPhysicalProductReturned",
  });
  const watchIsProduct = useWatch({
    control: form.control,
    name: "isProduct",
  });
  const isProductBrief = watchIsProduct ?? true;
  const offerLabels = getBriefOfferLabels(isProductBrief);
  const watchPronunciationAudioUrl = useWatch({
    control: form.control,
    name: "brandPronunciationAudioUrl",
  });
  const watchProductImageUrl = useWatch({
    control: form.control,
    name: "productImageUrl",
  });
  const watchReferenceLinks = useWatch({
    control: form.control,
    name: "referenceLinks",
  });
  const watchContentTypes =
    useWatch({
      control: form.control,
      name: "contentType",
    }) ?? [];
  const watchToneStyles =
    useWatch({
      control: form.control,
      name: "toneStyle",
    }) ?? [];
  const selectedScriptOption = useWatch({
    control: form.control,
    name: "scriptOption",
  });
  const watchScriptText = useWatch({
    control: form.control,
    name: "scriptText",
  });

  /**
   * The three AI takes, streamed.
   *
   * Held in the hook rather than in the form: they are options, not an
   * answer, and only the one the brand picks becomes `scriptText`. That also
   * keeps them out of the saved draft, where a stale set of suggestions would
   * be restored days later as though the brand had chosen them.
   */
  const {
    scripts: generatedScripts,
    isStreaming,
    isComplete: scriptsComplete,
    generate: generateScripts,
  } = useStreamBriefScript();

  const handleGenerateScripts = () => {
    const values = form.getValues();
    void generateScripts({
      brandName: effectiveBrandName || undefined,
      industry: optionalString(values.industry),
      isProduct: values.isProduct ?? true,
      productName: optionalString(values.productName),
      productDescription: optionalString(values.productDescription),
      durationBucket: values.durationBucket as BriefDurationBucket | undefined,
      contentType: values.contentType?.length
        ? (values.contentType as BriefContentType[])
        : undefined,
      toneStyle: values.toneStyle?.length
        ? (values.toneStyle as BriefToneStyle[])
        : undefined,
      shootLocationKind: values.shootLocationKind as
        | BriefShootLocationKind
        | undefined,
      keyNoteToInclude: optionalString(values.keyNoteToInclude),
      ctaNote: optionalString(values.ctaNote),
      finalNotes: optionalString(values.finalNotes),
      // Known only when the brief is written against an order, so the script
      // can sound like the creator who will actually film it.
      creatorNiche: creatorData?.primaryNiche ?? undefined,
      creatorLanguages: creatorData?.languages?.length
        ? creatorData.languages
        : undefined,
    });
  };

  const handlePickGeneratedScript = (script: string) => {
    form.setValue("scriptText", script, {
      shouldDirty: true,
      shouldValidate: true,
    });
  };

  useEffect(() => {
    if (brandProfileState?.kind !== "ready") {
      return;
    }

    const profile = brandProfileState.profile;
    const defaults: Partial<CreateBriefValues> = {
      brandName: effectiveBrandName || undefined,
      brandLogoUrl: profile.logoUrl ?? undefined,
      brandPronunciationAudioKey:
        profile.brandPronunciationAudioKey ?? undefined,
      brandPronunciationAudioUrl:
        profile.brandPronunciationAudioUrl ?? undefined,
    };

    (
      Object.entries(defaults) as Array<
        [keyof CreateBriefValues, string | undefined]
      >
    ).forEach(([field, value]) => {
      if (!value) return;
      const fieldState = form.getFieldState(field);
      const currentValue = form.getValues(field);

      if (!fieldState.isDirty && !currentValue) {
        form.setValue(field, value, {
          shouldDirty: false,
          shouldTouch: false,
          shouldValidate: true,
        });
      }
    });
  }, [brandProfileState, effectiveBrandName, form]);

  const onSubmit = (data: CreateBriefValues) => {
    if (isEditMode && editBriefId) {
      const payload: Partial<CreateBriefPayload> = toCreateBriefPayload(data, {
        includeBrandName: true,
        fallbackBrandName: effectiveBrandName,
      });
      // The stored product image key is finalized (not a temp upload key).
      // Only send productImageKey when the user actually replaced the image,
      // otherwise the backend would reject the non-temp key.
      const currentImageKey = data.productImageKey?.trim();
      if (
        !currentImageKey ||
        currentImageKey === originalProductImageKeyRef.current
      ) {
        delete payload.productImageKey;
      }
      if (isReviseMode && orderId) {
        // Same gate as a first submit: the server enforces it too, this just
        // saves a round trip and a red toast.
        if (travelBlocksBriefSubmit) {
          toast.error("Add the travel add-on first", {
            description:
              "This brief asks for an on-location shoot, so the order needs the creator's travel add-on.",
          });
          return;
        }
        reviseBriefMutation.mutate({
          id: editBriefId,
          payload: { ...payload, orderId },
        });
        return;
      }
      updateBriefMutation.mutate({ id: editBriefId, payload });
      return;
    }
    createBriefMutation.mutate(
      toCreateBriefPayload(data, {
        includeBrandName: needsBrandName || !profileBrandName,
        fallbackBrandName: effectiveBrandName,
      }),
    );
  };

  const handleProductImageSelect = (file: File | null) => {
    if (!file) return;

    if (!supportedProductImageTypes.has(file.type)) {
      toast.error("Upload a JPG, PNG, or WebP product image.");
      return;
    }

    uploadProductImageMutation.mutate(file);
  };

  const handleRemoveProductImage = () => {
    form.setValue("productImageKey", "", {
      shouldDirty: true,
      shouldValidate: true,
    });
    form.setValue("productImageUrl", "", {
      shouldDirty: true,
      shouldValidate: true,
    });
    if (productImageInputRef.current) {
      productImageInputRef.current.value = "";
    }
  };

  const handleBriefTypeChange = (nextIsProduct: boolean) => {
    form.setValue("isProduct", nextIsProduct, {
      shouldDirty: true,
      shouldValidate: true,
    });
    if (!nextIsProduct) {
      form.setValue("willShipPhysicalProductToCreator", false, {
        shouldDirty: true,
        shouldValidate: true,
      });
      form.setValue("wantsPhysicalProductReturned", false, {
        shouldDirty: true,
        shouldValidate: true,
      });
      handleRemoveProductImage();
    }
  };

  const isSubmitting =
    createBriefMutation.isPending ||
    updateBriefMutation.isPending ||
    reviseBriefMutation.isPending;

  // Editing the brief of an order whose creator has not answered yet. The edit
  // goes back to that order rather than to the saved-brief library, and the
  // creator is shown the new version in place of the old one.
  const isReviseMode =
    isEditMode && isFromOrder && orderData?.status === "BRIEF_SUBMITTED";
  const isSubmittingBrief = submitBriefMutation.isPending;
  const isPronunciationUploadPending = uploadPronunciationMutation.isPending;
  const isProductImageUploadPending = uploadProductImageMutation.isPending;
  const isUploadPending =
    isPronunciationUploadPending || isProductImageUploadPending;
  const { errors: formErrors, submitCount } = form.formState;
  const missingFieldLabels =
    submitCount > 0
      ? listMissingBriefFieldLabels(formErrors, offerLabels)
      : [];
  const missingRequiredFields = missingFieldLabels.length > 0;

  const [showBanner, setShowBanner] = useState<boolean>(isFromOrder);
  const [newLink, setNewLink] = useState("");

  const handleAddLink = () => {
    const trimmedLink = newLink.trim();
    if (!trimmedLink) return;

    const { success } = z.url().safeParse(trimmedLink);
    if (!success) {
      toast.error("Please enter a valid URL");
      return;
    }

    const current = toReferenceLinks(form.getValues("referenceLinks"));
    if (!current.includes(trimmedLink)) {
      form.setValue(
        "referenceLinks",
        [...current, trimmedLink].join("\n"),
        { shouldDirty: true, shouldValidate: true },
      );
    }
    setNewLink("");
  };

  const handleRemoveLink = (linkToRemove: string) => {
    const current = toReferenceLinks(form.getValues("referenceLinks"));
    const updated = current.filter((l) => l !== linkToRemove);
    form.setValue("referenceLinks", updated.join("\n"), {
      shouldDirty: true,
      shouldValidate: true,
    });
  };

  // Prefill the form from the brief being edited (once, when it loads).
  useEffect(() => {
    if (!isEditMode || !editBrief) return;
    if (prefilledEditIdRef.current === editBrief.id) return;
    prefilledEditIdRef.current = editBrief.id;

    const script = (editBrief.script ?? null) as unknown as {
      mode?: ScriptOptionValue;
      text?: string;
    } | null;

    form.reset({
      ...createBriefDefaultValues,
      brandName: editBrief.brandName ?? "",
      industry: editBrief.industry ?? "",
      brandLogoUrl: editBrief.brandLogoUrl ?? "",
      brandPronunciationAudioKey: editBrief.brandPronunciationAudioKey ?? "",
      brandPronunciationAudioUrl: editBrief.brandPronunciationAudioUrl ?? "",
      productName: editBrief.productName ?? "",
      productDescription: editBrief.productDescription ?? "",
      productPageUrl: editBrief.productPageUrl ?? "",
      productImageKey: editBrief.productImageKey ?? "",
      productImageUrl: editBrief.productImageUrl ?? "",
      isProduct: editBrief.isProduct ?? true,
      willShipPhysicalProductToCreator:
        editBrief.willShipPhysicalProductToCreator ?? false,
      wantsPhysicalProductReturned:
        editBrief.wantsPhysicalProductReturned ?? false,
      shootLocationKind: editBrief.shootLocationKind ?? undefined,
      shootLocationAddress: editBrief.shootLocationAddress ?? "",
      durationBucket: editBrief.durationBucket ?? undefined,
      contentType:
        editBrief.contentType && editBrief.contentType.length > 0
          ? editBrief.contentType
          : createBriefDefaultValues.contentType,
      toneStyle:
        editBrief.toneStyle && editBrief.toneStyle.length > 0
          ? editBrief.toneStyle
          : createBriefDefaultValues.toneStyle,
      keyNoteToInclude: editBrief.keyNoteToInclude ?? "",
      ctaNote: editBrief.ctaNote ?? "",
      referenceLinks: (editBrief.referenceLinks ?? []).join("\n"),
      scriptOption: script?.mode ?? "CREATOR_WRITES",
      scriptText: script?.text ?? "",
      finalNotes: editBrief.finalNotes ?? "",
    });
    originalProductImageKeyRef.current = editBrief.productImageKey ?? null;
  }, [isEditMode, editBrief, form]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    // Editing loads live brief data, not a local draft.
    if (isEditMode) return;

    const rawDraft = window.localStorage.getItem(draftStorageKey);
    if (!rawDraft) return;

    try {
      const draft = JSON.parse(rawDraft) as Partial<CreateBriefValues>;
      const restoredValues: CreateBriefValues = {
        ...createBriefDefaultValues,
        ...draft,
        contentType:
          draft.contentType && draft.contentType.length > 0
            ? draft.contentType
            : createBriefDefaultValues.contentType,
        toneStyle:
          draft.toneStyle && draft.toneStyle.length > 0
            ? draft.toneStyle
            : createBriefDefaultValues.toneStyle,
      };

      form.reset(restoredValues);
      toast.info("Draft restored");
    } catch {
      window.localStorage.removeItem(draftStorageKey);
    }
  }, [draftStorageKey, form]);

  const handleSaveDraft = () => {
    if (typeof window === "undefined") return;

    window.localStorage.setItem(
      draftStorageKey,
      JSON.stringify(form.getValues()),
    );
    toast.success("Draft saved");
  };

  const toggleContentType = (value: BriefContentType) => {
    const next = watchContentTypes.includes(value)
      ? watchContentTypes.filter((item) => item !== value)
      : [...watchContentTypes, value];

    form.setValue("contentType", next, {
      shouldDirty: true,
      shouldValidate: true,
    });
  };

  const toggleToneStyle = (value: BriefToneStyle) => {
    const next = watchToneStyles.includes(value)
      ? watchToneStyles.filter((item) => item !== value)
      : [...watchToneStyles, value];

    form.setValue("toneStyle", next, {
      shouldDirty: true,
      shouldValidate: true,
    });
  };

  const watchProductName = useWatch({
    control: form.control,
    name: "productName",
  });

  // A saved brief picked from the sidebar/drawer opens the order picker so it
  // can be submitted to one or more orders awaiting a brief.
  const handleSubmitExistingBrief = (brief: Brief) => {
    setSubmitDialogBriefId(brief.id);
  };

  const scriptOptions = [
    {
      id: "BRAND_PROVIDED" as const,
      title: "I will provide the script",
      desc: "I already have a script",
      icon: <FileText className="size-5 text-muted-foreground" />,
    },
    {
      id: "CREATOR_WRITES" as const,
      title: "Creator writes script",
      desc: "Creator will write script for you",
      icon: <FileEdit className="size-5 text-primary" />,
      highlighted: true,
    },
    {
      id: "AI_ASSISTED" as const,
      title: "AI helps generate script",
      desc: "Get AI-generated script suggestions",
      badge: "BETA",
      icon: <Sparkles className="size-5 text-emerald-500" />,
      greenIcon: true,
    },
  ];

  return (
    <div className="flex-1 flex flex-col">
      <div className="w-full min-w-0 px-4 sm:px-6 lg:px-8 xl:px-10 2xl:px-12 py-3 lg:py-4 flex-1 flex flex-col">
        {showBanner && (
          <div className="w-full px-0 lg:px-6 mb-6">
            <PaymentSuccessBanner
              orderId={orderId}
              creatorName={creatorName}
              onDismiss={() => setShowBanner(false)}
            />
          </div>
        )}

        {isReviseMode && (
          <div className="w-full px-0 lg:px-6 mb-6">
            <div
              className="flex items-start gap-3 rounded-xl border border-amber-500/35 bg-amber-50 px-4 py-3 text-[13px] leading-relaxed text-amber-900 dark:bg-amber-950/40 dark:text-amber-100"
              role="status"
            >
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>
                <span className="font-semibold">
                  {creatorName
                    ? `${creatorName} hasn't accepted this brief yet.`
                    : "The creator hasn't accepted this brief yet."}
                </span>{" "}
                Your changes replace the version they are looking at. Other
                orders using this brief are not affected, and the saved brief in
                your library stays as it is.
              </span>
            </div>
          </div>
        )}

        {/* Two columns only from 1024px. The saved-briefs panel has a 320px
            floor, so at 768px it left the form roughly 330px of usable width —
            narrower than the form gets on a phone, and every inner two-up row
            inside it collapsed. Under 1024px the form takes the full line and
            the panel is reached through its drawer button. */}
        <div className="mx-auto flex w-full flex-col items-stretch gap-4 pb-8 pt-0 lg:flex-row lg:items-start lg:gap-6 lg:pb-6">
          <section className="flex min-w-0 flex-[2] flex-col overflow-hidden rounded-[var(--radius)] border border-border bg-white shadow-sm dark:bg-card">
            <div className="flex shrink-0 items-center gap-3 border-b border-border px-4 py-4 sm:px-6 sm:py-5">
              <div className="grid size-[38px] shrink-0 place-items-center rounded-[11px] bg-primary/12 text-primary">
                <Pen size={19} />
              </div>
              <div>
                <h2 className="font-heading m-0 text-[17px] font-extrabold tracking-tight text-foreground">
                  {isEditMode ? "Edit brief" : "New brief"}
                </h2>
                <div className="mt-0.5 text-[12.5px] font-medium text-muted-foreground">
                  {watchProductName?.trim() || "Untitled brief"} ·{" "}
                  {isReviseMode ? "resubmitting" : isEditMode ? "editing" : "draft"}
                </div>
              </div>
              <div className="ml-auto flex shrink-0 items-center gap-2">
                <BriefsDrawerButton onSubmitBrief={handleSubmitExistingBrief} />
                <button
                  type="button"
                  className="cursor-pointer rounded-full border-0 bg-muted px-3.5 py-1.5 text-xs font-bold text-muted-foreground transition-colors hover:bg-muted-foreground/15 hover:text-foreground"
                  onClick={() => {
                    form.reset(createBriefDefaultValues);
                    toast.info("Form cleared");
                  }}
                >
                  Clear
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-[22px]">
              <form onSubmit={form.handleSubmit(onSubmit)} id="brief-form" className="space-y-0">
                <div className="mb-[22px] border-b border-dashed border-border pb-[22px] last:mb-0 last:border-b-0 last:pb-1">
                  <BriefTypePicker
                    value={isProductBrief ? "product" : "service"}
                    onChange={handleBriefTypeChange}
                  />
                  <div className="font-heading mb-4 flex items-center gap-2.5 text-[13px] font-extrabold tracking-wide text-foreground">
                    <span className="grid size-[22px] shrink-0 place-items-center rounded-[7px] bg-foreground text-[11px] font-extrabold leading-none text-[#c6ff3d]">
                      1
                    </span>
                    {offerLabels.sectionTitle}
                  </div>
                  <div className="space-y-6">
                  <div className="grid gap-6 lg:grid-cols-2">
                    <BriefBrandNameFields
                      isAgencyBriefAuthor={isAgencyBriefAuthor}
                      needsBrandName={needsBrandName}
                      effectiveBrandName={effectiveBrandName}
                      form={form}
                    />
                    <div className="space-y-2 min-w-0">
                      <Label
                        htmlFor="productName"
                        className="text-xs font-semibold text-foreground/80"
                      >
                        {offerLabels.name} <span className="text-destructive">*</span>
                      </Label>
                      <Input
                        id="productName"
                        placeholder="Vitamin C Face Serum"
                        className="rounded-lg bg-white"
                        {...form.register("productName")}
                      />
                      {form.formState.errors.productName && (
                        <p className="text-[11px] text-destructive mt-1">
                          {form.formState.errors.productName.message}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="grid gap-6 lg:grid-cols-2">
                    <div className="space-y-2 min-w-0">
                      <Label
                        htmlFor="industry"
                        className="text-xs font-semibold text-foreground/80"
                      >
                        Industry{" "}
                        <span className="text-muted-foreground font-normal">
                          (optional)
                        </span>
                      </Label>
                      <Input
                        id="industry"
                        placeholder="e.g. Skincare, Fashion, Tech"
                        className="rounded-lg bg-white"
                        {...form.register("industry")}
                      />
                    </div>
                    <div className="space-y-2 min-w-0">
                      <Label
                        htmlFor="brandLogoUrl"
                        className="text-xs font-semibold text-foreground/80"
                      >
                        Brand Logo URL{" "}
                        <span className="text-muted-foreground font-normal">
                          (optional)
                        </span>
                      </Label>
                      <Input
                        id="brandLogoUrl"
                        placeholder="https://example.com/logo.png"
                        className="rounded-lg bg-white"
                        {...form.register("brandLogoUrl")}
                      />
                      {form.formState.errors.brandLogoUrl && (
                        <p className="text-[11px] text-destructive mt-1">
                          {form.formState.errors.brandLogoUrl.message}
                        </p>
                      )}
                    </div>
                  </div>

                  {isProductBrief ? (
                    <div className="rounded-[14px] border border-border bg-muted/40 px-4.5 py-4">
                      <h3 className="mb-3.5 text-sm font-bold tracking-tight text-foreground">
                        Physical product &amp; shipping
                      </h3>

                      <div className="flex flex-wrap items-center justify-between gap-3.5 py-1">
                        <span
                          className="grid size-9 shrink-0 place-items-center rounded-full bg-primary/10 text-primary"
                          aria-hidden
                        >
                          <Truck className="size-4" strokeWidth={2} />
                        </span>
                        <div className="min-w-0 flex-1">
                          <Label
                            htmlFor="willShipPhysicalProductToCreator"
                            className="m-0 text-[13px] font-semibold leading-snug text-foreground"
                          >
                            Will you ship a physical product to the creator?
                          </Label>
                          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                            Enable if you&apos;ll send the product for the video.
                          </p>
                        </div>
                        <Switch
                          id="willShipPhysicalProductToCreator"
                          checked={watchWillShip ?? false}
                          onCheckedChange={(checked) => {
                            form.setValue(
                              "willShipPhysicalProductToCreator",
                              checked,
                              {
                                shouldDirty: true,
                                shouldValidate: true,
                              },
                            );
                            if (!checked) {
                              form.setValue(
                                "wantsPhysicalProductReturned",
                                false,
                                {
                                  shouldDirty: true,
                                  shouldValidate: true,
                                },
                              );
                            }
                          }}
                        />
                      </div>

                      <div className="my-3.5 h-px bg-border/90" />

                      <div
                        className={cn(
                          "flex flex-wrap items-center justify-between gap-3.5 py-1",
                          !watchWillShip && "opacity-55",
                        )}
                      >
                        <span
                          className="grid size-9 shrink-0 place-items-center rounded-full bg-primary/10 text-primary"
                          aria-hidden
                        >
                          <Undo2 className="size-4" strokeWidth={2} />
                        </span>
                        <div className="min-w-0 flex-1">
                          <Label
                            htmlFor="wantsPhysicalProductReturned"
                            className="m-0 text-[13px] font-semibold leading-snug text-foreground"
                          >
                            Do you want the physical product back?
                          </Label>
                          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                            Return shipping must be arranged from your side
                            (brand/agency). The creator does not cover return
                            shipping.
                          </p>
                        </div>
                        <Switch
                          id="wantsPhysicalProductReturned"
                          checked={watchWantsReturned ?? false}
                          disabled={!watchWillShip}
                          onCheckedChange={(checked) => {
                            form.setValue(
                              "wantsPhysicalProductReturned",
                              checked,
                              {
                                shouldDirty: true,
                                shouldValidate: true,
                              },
                            );
                          }}
                        />
                      </div>
                    </div>
                  ) : null}

                  <div className="space-y-2 min-w-0">
                    <Label
                      htmlFor="productPageUrl"
                      className="text-xs font-semibold text-foreground/80"
                    >
                      {offerLabels.pageUrlOptional}{" "}
                      <span className="text-muted-foreground font-normal">
                        (optional)
                      </span>
                    </Label>
                    <Input
                      id="productPageUrl"
                      placeholder="https://glowupskincare.com/vitamin-c-serum"
                      className="rounded-lg bg-white"
                      {...form.register("productPageUrl")}
                    />
                    {form.formState.errors.productPageUrl && (
                      <p className="text-[11px] text-destructive mt-1">
                        {form.formState.errors.productPageUrl.message}
                      </p>
                    )}
                  </div>

                  <div className="space-y-3 min-w-0">
                    {isProductBrief ? (
                      <>
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="space-y-1">
                        <Label className="text-xs font-semibold text-foreground/80">
                          {offerLabels.image}{" "}
                          <span className="text-destructive">*</span>
                        </Label>
                        <p className="text-[11px] text-muted-foreground">
                          JPG, PNG, or WebP image creators can reference.
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          ref={productImageInputRef}
                          type="file"
                          accept={productImageAccept}
                          className="hidden"
                          disabled={isSubmitting || isProductImageUploadPending}
                          onChange={(event) => {
                            handleProductImageSelect(
                              event.target.files?.[0] ?? null,
                            );
                            event.currentTarget.value = "";
                          }}
                        />
                        <Button
                          type="button"
                          variant="secondary"
                          className="shrink-0"
                          disabled={isSubmitting || isProductImageUploadPending}
                          onClick={() => productImageInputRef.current?.click()}
                        >
                          {isProductImageUploadPending ? (
                            <Spinner className="mr-2 size-4" aria-hidden />
                          ) : (
                            <Upload className="mr-2 size-4" aria-hidden />
                          )}
                          {isProductImageUploadPending
                            ? "Uploading..."
                            : watchProductImageUrl
                              ? "Replace"
                              : "Upload"}
                        </Button>
                        {watchProductImageUrl ? (
                          <Button
                            type="button"
                            variant="ghost"
                            className="shrink-0"
                            disabled={isSubmitting || isProductImageUploadPending}
                            onClick={handleRemoveProductImage}
                          >
                            Remove
                          </Button>
                        ) : null}
                      </div>
                    </div>

                    <div className="flex items-center gap-4 rounded-xl border border-border/40 bg-muted/10 p-3">
                      <div className="relative flex size-24 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border/60 bg-white">
                        {watchProductImageUrl ? (
                          <Image
                            src={watchProductImageUrl}
                            alt="Product image preview"
                            fill
                            className="object-cover"
                            sizes="96px"
                          />
                        ) : (
                          <ImageIcon className="size-6 text-muted-foreground" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-foreground">
                          {isProductImageUploadPending
                            ? "Uploading product image..."
                            : watchProductImageUrl
                              ? "Image uploaded for this brief"
                              : "No product image uploaded yet"}
                        </p>
                        <p className="mt-1 text-[11px] text-muted-foreground">
                          The image is finalized when you save the brief.
                        </p>
                      </div>
                    </div>
                    {form.formState.errors.productImageKey && (
                      <p className="text-[11px] text-destructive mt-1">
                        {form.formState.errors.productImageKey.message}
                      </p>
                    )}
                    {form.formState.errors.productImageUrl && (
                      <p className="text-[11px] text-destructive mt-1">
                        {form.formState.errors.productImageUrl.message}
                      </p>
                    )}
                      </>
                    ) : null}
                  </div>

                  <div className="space-y-2 min-w-0">
                    <Label
                      htmlFor="productDescription"
                      className="text-xs font-semibold text-foreground/80"
                    >
                      {offerLabels.description}{" "}
                      <span className="text-destructive">*</span>
                    </Label>
                    <Textarea
                      id="productDescription"
                      placeholder="A powerful Vitamin C serum that brightens skin, reduces dark spots and gives a healthy glow. Suitable for all skin types."
                      className="min-h-[100px] resize-y rounded-lg bg-white"
                      {...form.register("productDescription")}
                    />
                    {form.formState.errors.productDescription && (
                      <p className="text-[11px] text-destructive mt-1">
                        {form.formState.errors.productDescription.message}
                      </p>
                    )}
                    <div className="flex justify-end">
                      <span className="text-[10px] text-muted-foreground">
                        118/500
                      </span>
                    </div>
                  </div>

                  <div className="space-y-2 min-w-0">
                    <Label className="text-xs font-semibold text-foreground/80">
                      Brand Pronunciation Audio{" "}
                      <span className="text-muted-foreground font-normal">
                        (optional)
                      </span>
                    </Label>
                    <div className="max-w-md">
                      <BrandPronunciationAudioField
                        disabled={isSubmitting}
                        uploading={isPronunciationUploadPending}
                        audioUrl={watchPronunciationAudioUrl || null}
                        hasRecording={Boolean(watchPronunciationAudioUrl)}
                        onRecordingReady={(blob) =>
                          uploadPronunciationMutation.mutate(blob)
                        }
                        onRemove={() => {
                          form.setValue("brandPronunciationAudioKey", "", {
                            shouldDirty: true,
                            shouldValidate: true,
                          });
                          form.setValue("brandPronunciationAudioUrl", "", {
                            shouldDirty: true,
                            shouldValidate: true,
                          });
                        }}
                      />
                    </div>
                  </div>
                  </div>
                </div>

                <div className="mb-[22px] border-b border-dashed border-border pb-[22px] last:mb-0 last:border-b-0 last:pb-1">
                  <div className="font-heading mb-4 flex items-center gap-2.5 text-[13px] font-extrabold tracking-wide text-foreground">
                    <span className="grid size-[22px] shrink-0 place-items-center rounded-[7px] bg-foreground text-[11px] font-extrabold leading-none text-[#c6ff3d]">
                      2
                    </span>
                    What should the video include?
                  </div>
                  <div className="space-y-6">
                  <p className="text-sm text-muted-foreground">
                    Select all that apply
                  </p>

                  <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
                    {fieldOptions.contentTypes.map((contentType) => {
                      const isSelected =
                        watchContentTypes.includes(contentType);
                      const ContentTypeIcon =
                        contentTypeIcons[contentType] ?? Video;
                      return (
                        <div
                          key={contentType}
                          onClick={() => toggleContentType(contentType)}
                          className={cn(
                            "relative flex flex-col items-center justify-center p-4 rounded-xl border-2 cursor-pointer transition-all text-center",
                            isSelected
                              ? "border-primary bg-primary/5 text-primary"
                              : "border-border/40 hover:border-border/80 text-foreground",
                          )}
                        >
                          {isSelected && (
                            <div className="absolute top-2 right-2 flex size-4 items-center justify-center rounded bg-primary text-white">
                              <Check className="size-3" />
                            </div>
                          )}
                          {!isSelected && (
                            <div className="absolute top-2 right-2 size-4 rounded border border-border/60" />
                          )}
                          <ContentTypeIcon
                            className={cn(
                              "size-5 mb-2",
                              isSelected
                                ? "text-primary"
                                : "text-muted-foreground",
                            )}
                          />
                          <span className="text-xs font-semibold mt-1">
                            {getOptionLabel(contentTypeLabels, contentType)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                  {form.formState.errors.contentType && (
                    <p className="text-[11px] text-destructive">
                      {form.formState.errors.contentType.message}
                    </p>
                  )}

                  <div className="grid gap-6 lg:grid-cols-2 pt-2">
                    <div className="space-y-2 min-w-0">
                      <Label
                        htmlFor="durationBucket"
                        className="text-xs font-semibold text-foreground/80"
                      >
                        Video Length
                      </Label>
                      <Select
                        onValueChange={(val) =>
                          form.setValue(
                            "durationBucket",
                            val as BriefDurationBucket,
                            {
                              shouldDirty: true,
                              shouldValidate: true,
                            },
                          )
                        }
                      >
                        <SelectTrigger
                          id="durationBucket"
                          className="rounded-lg bg-white"
                        >
                          <SelectValue placeholder="Up to 60 seconds (Included)" />
                        </SelectTrigger>
                        <SelectContent>
                          {fieldOptions.durationBuckets.map(
                            (durationBucket) => (
                              <SelectItem
                                key={durationBucket}
                                value={durationBucket}
                              >
                                {getOptionLabel(
                                  durationBucketLabels,
                                  durationBucket,
                                )}
                              </SelectItem>
                            ),
                          )}
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-2 min-w-0">
                      <Label
                        htmlFor="shootLocationKind"
                        className="text-xs font-semibold text-foreground/80"
                      >
                        Shoot Location
                      </Label>
                      <Select
                        onValueChange={(val) =>
                          form.setValue(
                            "shootLocationKind",
                            val as BriefShootLocationKind,
                            { shouldDirty: true, shouldValidate: true },
                          )
                        }
                      >
                        <SelectTrigger
                          id="shootLocationKind"
                          className="rounded-lg bg-white"
                        >
                          <SelectValue placeholder="Select shoot location" />
                        </SelectTrigger>
                        <SelectContent>
                          {fieldOptions.shootLocationKinds.map(
                            (shootLocationKind) => (
                              <SelectItem
                                key={shootLocationKind}
                                value={shootLocationKind}
                              >
                                {getOptionLabel(
                                  shootLocationKindLabels,
                                  shootLocationKind,
                                )}
                              </SelectItem>
                            ),
                          )}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  {isFromOrder && needsTravelAddOn && !isOrderLoading && (
                    <div ref={travelBannerRef} className="scroll-mt-24">
                      {travelAlreadyOnOrder ? (
                        <div className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50/60 p-4">
                          <Check
                            className="size-4 text-emerald-700 mt-0.5 shrink-0"
                            aria-hidden
                          />
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-emerald-900">
                              Travel is covered on this order
                            </p>
                            <p className="text-xs text-emerald-800/70 mt-0.5">
                              {creatorName ?? "The creator"} can come to the
                              location you picked.
                            </p>
                          </div>
                        </div>
                      ) : creatorOffersTravel ? (
                        <div className="rounded-xl border border-primary/30 bg-primary/5 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                          <div className="flex items-start gap-3 min-w-0">
                            <MapPin
                              className="size-4 text-primary mt-0.5 shrink-0"
                              aria-hidden
                            />
                            <div className="min-w-0">
                              <p className="text-sm font-bold text-foreground">
                                This shoot needs the creator to travel
                              </p>
                              <p className="text-xs text-muted-foreground mt-0.5">
                                You didn&apos;t add travel at checkout. Add it to
                                this order to submit a brief with an on-location
                                shoot — or pick a location that doesn&apos;t need
                                the creator to travel. Non-refundable once paid.
                              </p>
                            </div>
                          </div>
                          <Button
                            type="button"
                            onClick={handleBuyTravelAddOn}
                            disabled={isBuyingTravel || !canBuyTravelNow}
                            className="rounded-xl font-bold px-6 h-11 shrink-0"
                          >
                            {isBuyingTravel ? (
                              <>
                                <Spinner className="mr-2 size-4" aria-hidden />
                                Processing...
                              </>
                            ) : (
                              <>
                                Add travel —{" "}
                                {formatMoneyPaise(
                                  travelUnitPaise ?? 0,
                                  orderData?.currency,
                                )}
                              </>
                            )}
                          </Button>
                        </div>
                      ) : (
                        <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50/70 p-4">
                          <AlertTriangle
                            className="size-4 text-amber-700 mt-0.5 shrink-0"
                            aria-hidden
                          />
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-amber-900">
                              {creatorName ?? "This creator"} doesn&apos;t offer
                              travel to a shoot location
                            </p>
                            <p className="text-xs text-amber-800/80 mt-0.5">
                              You can still send this brief, but they may reject
                              it. Consider a location close to them, or
                              Creator&apos;s Own Setup.
                            </p>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {(watchShootLocation === "BRAND_SELECTED_LOCATION" ||
                    watchShootLocation === "OUTDOOR_PUBLIC_LOCATION") && (
                    <div className="space-y-2 min-w-0">
                      <Label
                        htmlFor="shootLocationAddress"
                        className="text-xs font-semibold text-foreground/80"
                      >
                        Location Address{" "}
                        <span className="text-destructive">*</span>
                      </Label>
                      <Input
                        id="shootLocationAddress"
                        placeholder="Enter the shoot location address"
                        className="rounded-lg bg-white"
                        {...form.register("shootLocationAddress")}
                      />
                      {form.formState.errors.shootLocationAddress && (
                        <p className="text-[11px] text-destructive mt-1">
                          {form.formState.errors.shootLocationAddress.message}
                        </p>
                      )}
                    </div>
                  )}
                  </div>
                </div>

                <div className="mb-[22px] border-b border-dashed border-border pb-[22px] last:mb-0 last:border-b-0 last:pb-1">
                  <div className="font-heading mb-4 flex items-center gap-2.5 text-[13px] font-extrabold tracking-wide text-foreground">
                    <span className="grid size-[22px] shrink-0 place-items-center rounded-[7px] bg-foreground text-[11px] font-extrabold leading-none text-[#c6ff3d]">
                      3
                    </span>
                    Content Style & Tone
                  </div>
                  <div className="space-y-6">
                  <p className="text-sm text-muted-foreground">
                    Choose the style that best matches your brand
                  </p>

                  <div className="flex flex-wrap gap-2 sm:gap-3">
                    {fieldOptions.toneStyles.map((toneStyle) => (
                      <div
                        key={toneStyle}
                        onClick={() => toggleToneStyle(toneStyle)}
                        className={cn(
                          "px-4 py-2 rounded-full border text-sm font-medium cursor-pointer transition-colors",
                          watchToneStyles.includes(toneStyle)
                            ? "border-primary bg-white text-primary"
                            : "border-border/40 bg-white text-foreground hover:bg-muted/30",
                        )}
                      >
                        {getOptionLabel(toneStyleLabels, toneStyle)}
                      </div>
                    ))}
                  </div>
                  {form.formState.errors.toneStyle && (
                    <p className="text-[11px] text-destructive">
                      {form.formState.errors.toneStyle.message}
                    </p>
                  )}

                  <div className="space-y-2 pt-2 min-w-0">
                    <Label className="text-xs font-semibold text-foreground/80">
                      Key points to include in the video{" "}
                      <span className="text-destructive">*</span>
                    </Label>
                    <Textarea
                      className="min-h-[120px] resize-y rounded-lg bg-white"
                      {...form.register("keyNoteToInclude")}
                    />
                    {form.formState.errors.keyNoteToInclude && (
                      <p className="text-[11px] text-destructive mt-1">
                        {form.formState.errors.keyNoteToInclude.message}
                      </p>
                    )}
                  </div>

                  <div className="space-y-2 min-w-0">
                    <Label className="text-xs font-semibold text-foreground/80">
                      Call to Action (CTA){" "}
                      <span className="text-destructive">*</span>
                    </Label>
                    <Input
                      placeholder="Shop now and glow every day"
                      className="rounded-lg bg-white"
                      {...form.register("ctaNote")}
                    />
                    {form.formState.errors.ctaNote && (
                      <p className="text-[11px] text-destructive mt-1">
                        {form.formState.errors.ctaNote.message}
                      </p>
                    )}
                  </div>
                  </div>
                </div>

                <div className="mb-[22px] border-b border-dashed border-border pb-[22px] last:mb-0 last:border-b-0 last:pb-1">
                  <div className="font-heading mb-4 flex items-center gap-2.5 text-[13px] font-extrabold tracking-wide text-foreground">
                    <span className="grid size-[22px] shrink-0 place-items-center rounded-[7px] bg-foreground text-[11px] font-extrabold leading-none text-[#c6ff3d]">
                      4
                    </span>
                    References & Inspiration
                    <span className="text-[11px] font-600 text-muted-foreground ml-1">(optional)</span>
                  </div>
                  <div className="space-y-6">
                  
                  <div className="space-y-3 min-w-0">
                    <Label
                      htmlFor="newReferenceLink"
                      className="text-xs font-semibold text-foreground/80"
                    >
                      Add Reference Links{" "}
                      
                    </Label>
                    <div className="flex gap-2">
                      <Input
                        id="newReferenceLink"
                        placeholder="https://www.instagram.com/reel/C3..."
                        className="rounded-lg bg-white"
                        value={newLink}
                        onChange={(e) => setNewLink(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            handleAddLink();
                          }
                        }}
                      />
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={handleAddLink}
                        className="shrink-0"
                      >
                        <Plus className="size-4 mr-1" /> Add
                      </Button>
                    </div>
                    {toReferenceLinks(watchReferenceLinks).length > 0 && (
                      <div className="flex flex-col gap-2 mt-2">
                        {toReferenceLinks(watchReferenceLinks).map((link, i) => (
                          <div
                            key={i}
                            className="flex items-center justify-between px-3 py-2 bg-muted/50 rounded-lg border border-border/50 text-sm"
                          >
                            <span className="truncate mr-4 text-muted-foreground">
                              {link}
                            </span>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="size-6 shrink-0 text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                              onClick={() => handleRemoveLink(link)}
                            >
                              <X className="size-4" />
                            </Button>
                          </div>
                        ))}
                      </div>
                    )}
                    {form.formState.errors.referenceLinks && (
                      <p className="text-[11px] text-destructive mt-1">
                        {form.formState.errors.referenceLinks.message}
                      </p>
                    )}
                  </div>
                  </div>
                </div>

                <div className="mb-[22px] border-b border-dashed border-border pb-[22px] last:mb-0 last:border-b-0 last:pb-1">
                  <div className="font-heading mb-4 flex items-center gap-2.5 text-[13px] font-extrabold tracking-wide text-foreground">
                    <span className="grid size-[22px] shrink-0 place-items-center rounded-[7px] bg-foreground text-[11px] font-extrabold leading-none text-[#c6ff3d]">
                      5
                    </span>
                    Script
                  </div>
                  <div className="space-y-6">
                  <p className="text-sm text-muted-foreground">
                    How would you like the script for this video?
                  </p>

                  <div className="grid gap-4 lg:grid-cols-3">
                    {scriptOptions.map((opt) => (
                      <div
                        key={opt.id}
                        onClick={() =>
                          form.setValue("scriptOption", opt.id, {
                            shouldDirty: true,
                            shouldValidate: true,
                          })
                        }
                        className={cn(
                          "p-4 rounded-xl border-2 cursor-pointer transition-all flex flex-col justify-between min-h-[120px]",
                          selectedScriptOption === opt.id
                            ? opt.greenIcon
                              ? "border-emerald-500 bg-emerald-50/30"
                              : "border-primary bg-primary/5"
                            : "border-border/40 hover:border-border/80 bg-white",
                        )}
                      >
                        <div>
                          <div className="flex items-start justify-between mb-2">
                            {opt.icon}
                            {opt.badge && (
                              <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-700">
                                {opt.badge}
                              </span>
                            )}
                          </div>
                          <h3
                            className={cn(
                              "font-bold text-sm",
                              selectedScriptOption === opt.id && opt.highlighted
                                ? "text-primary"
                                : selectedScriptOption === opt.id &&
                                    opt.greenIcon
                                  ? "text-emerald-700"
                                  : "",
                            )}
                          >
                            {opt.title}
                          </h3>
                          <p className="text-xs text-muted-foreground mt-1">
                            {opt.desc}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                  {selectedScriptOption === "AI_ASSISTED" && (
                    <AiScriptGenerator
                      isStreaming={isStreaming}
                      isComplete={scriptsComplete}
                      scripts={generatedScripts}
                      onGenerate={handleGenerateScripts}
                      onPick={handlePickGeneratedScript}
                      currentScript={watchScriptText ?? ""}
                    />
                  )}

                  {(selectedScriptOption === "BRAND_PROVIDED" ||
                    (selectedScriptOption === "AI_ASSISTED" &&
                      Boolean(watchScriptText?.trim()))) && (
                    <div className="space-y-2">
                      <Label
                        htmlFor="scriptText"
                        className="text-xs font-semibold text-foreground/80"
                      >
                        Script
                      </Label>
                      <Textarea
                        id="scriptText"
                        placeholder="Paste the script, scene notes, or talking points the creator should follow."
                        className="min-h-[140px] resize-y rounded-lg bg-white"
                        {...form.register("scriptText")}
                      />
                      {selectedScriptOption === "AI_ASSISTED" && (
                        <p className="text-[11px] text-muted-foreground">
                          Edit this freely — it saves with the brief exactly as
                          you leave it.
                        </p>
                      )}
                      {form.formState.errors.scriptText && (
                        <p className="text-[11px] text-destructive">
                          {form.formState.errors.scriptText.message}
                        </p>
                      )}
                    </div>
                  )}
                  </div>
                </div>

                <div className="mb-[22px] border-b border-dashed border-border pb-[22px] last:mb-0 last:border-b-0 last:pb-1">
                  <div className="font-heading mb-4 flex items-center gap-2.5 text-[13px] font-extrabold tracking-wide text-foreground">
                    <span className="grid size-[22px] shrink-0 place-items-center rounded-[7px] bg-foreground text-[11px] font-extrabold leading-none text-[#c6ff3d]">
                      6
                    </span>
                    Any do&apos;s and don&apos;ts?
                  </div>
                  <div className="space-y-4">
                  <p className="text-sm text-muted-foreground">
                    Tell the creator anything specific to keep in mind.
                  </p>

                  <div className="min-w-0">
                    <Textarea
                      placeholder="Do not mention other brands. Avoid medical claims."
                      className="min-h-[100px] resize-y rounded-lg bg-white"
                      {...form.register("finalNotes")}
                    />
                    <div className="flex justify-end mt-1">
                      <span className="text-[10px] text-muted-foreground">
                        57/300
                      </span>
                    </div>
                  </div>
                  </div>
                </div>

              {savedBriefId && isFromOrder && (
                <div
                  ref={submitSectionRef}
                  className={cn(
                    "mt-6 scroll-mt-24 rounded-xl border p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4",
                    travelBlocksBriefSubmit
                      ? "border-amber-200 bg-amber-50/70"
                      : "border-emerald-200 bg-emerald-50/60",
                  )}
                >
                  <div>
                    {travelBlocksBriefSubmit ? (
                      <>
                        <h3 className="font-bold text-sm text-amber-900">
                          Brief saved — travel still needs to be added
                        </h3>
                        <p className="text-xs text-amber-800/80 mt-0.5">
                          This brief asks for an on-location shoot. Add the
                          travel add-on above, or change the shoot location, to
                          send it to {creatorName ?? "the creator"}.
                        </p>
                      </>
                    ) : (
                      <>
                        <h3 className="font-bold text-sm text-emerald-900">
                          Brief saved! Ready to send?
                        </h3>
                        <p className="text-xs text-emerald-800/70 mt-0.5">
                          Submit the brief to {creatorName ?? "the creator"} so
                          they can start working.
                        </p>
                      </>
                    )}
                  </div>
                  <Button
                    type="button"
                    onClick={handleSubmitBrief}
                    disabled={isSubmittingBrief || travelBlocksBriefSubmit}
                    className="rounded-xl font-bold px-8 h-11 bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm shrink-0"
                  >
                    {isSubmittingBrief ? (
                      <>
                        <Spinner className="mr-2 size-4" aria-hidden />
                        Submitting...
                      </>
                    ) : (
                      <>
                        Submit Brief to Creator
                        <ArrowRight className="ml-2 size-4" />
                      </>
                    )}
                  </Button>
                </div>
              )}
              </form>
            </div>

            <div className="flex shrink-0 flex-col gap-3 border-t border-border bg-muted/40 px-4 py-4 sm:px-6">
              {missingRequiredFields ? (
                <div
                  className="flex w-full items-start gap-2.5 rounded-xl border border-amber-500/35 bg-amber-50 px-3 py-2.5 text-[13px] font-semibold leading-snug text-amber-900 dark:bg-amber-950/40 dark:text-amber-100"
                  role="alert"
                >
                  <AlertTriangle
                    className="mt-px size-4 shrink-0"
                    aria-hidden
                  />
                  <span>
                    {missingFieldLabels.length === 1
                      ? `Looks like ${missingFieldLabels[0]} is still empty — fill that in above and try again.`
                      : `Looks like a few things are still empty: ${missingFieldLabels.join(", ")}. Fill those in above and try again.`}
                  </span>
                </div>
              ) : null}
              <div ref={formActionsRef} className="flex w-full items-center gap-3">
              {!isEditMode && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleSaveDraft}
                  disabled={
                    isSubmitting ||
                    isUploadPending ||
                    isSubmittingBrief ||
                    Boolean(savedBriefId)
                  }
                  className="rounded-xl font-bold bg-white text-foreground"
                >
                  <FileText className="mr-2 size-4" /> Save as draft
                </Button>
              )}
              <div className="flex-1" />
              <Button
                type="submit"
                form="brief-form"
                disabled={
                  isSubmitting ||
                  isUploadPending ||
                  isSubmittingBrief ||
                  Boolean(savedBriefId)
                }
                className="rounded-xl font-bold px-8 shadow-sm transition-all hover:opacity-90 h-11 bg-primary text-primary-foreground"
              >
                {isSubmitting ? (
                  <>
                    <Spinner className="mr-2 size-4" aria-hidden />
                    Saving Brief...
                  </>
                ) : isProductImageUploadPending ? (
                  <>
                    <Spinner className="mr-2 size-4" aria-hidden />
                    Uploading Image...
                  </>
                ) : isPronunciationUploadPending ? (
                  <>
                    <Spinner className="mr-2 size-4" aria-hidden />
                    Uploading Audio...
                  </>
                ) : (
                  <>
                    {isReviseMode
                      ? "Update & resubmit"
                      : isEditMode
                        ? "Update brief"
                        : savedBriefId
                          ? "Brief Saved"
                          : "Create brief"}
                    {!savedBriefId && !isSubmitting && !isUploadPending && (
                      <ArrowRight className="ml-2 size-4" />
                    )}
                  </>
                )}
              </Button>
              </div>
            </div>
          </section>

          <ExistingBriefsSidebar onSubmitBrief={handleSubmitExistingBrief} />
        </div>
      </div>

      <SubmitBriefToOrdersDialog
        briefId={submitDialogBriefId}
        open={submitDialogBriefId !== null}
        onOpenChange={(open) => {
          if (!open) setSubmitDialogBriefId(null);
        }}
        preselectOrderId={orderId}
      />
    </div>
  );
}

export default function CreateBriefPage() {
  return (
    <Suspense>
      <CreateBriefPageContent />
    </Suspense>
  );
}
