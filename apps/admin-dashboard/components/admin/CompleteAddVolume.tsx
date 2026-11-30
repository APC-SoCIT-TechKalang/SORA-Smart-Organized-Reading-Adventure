"use client";
import { EnrichmentDiagnostics } from "./EnrichmentDiagnostics";
import type { EnrichmentReport } from "../../lib/enrichment-diagnostic-report";


import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft,
  BookOpenCheck,
  ImagePlus,
  LoaderCircle,
  Plus,
  ScanLine,
  Search,
  RefreshCw,
  RotateCcw,
  X,
} from "lucide-react";
import { database, usesReplacementSchema } from "../../lib/supabase";
import type { Shelf } from "./dashboard-data";
import { printBookLabels, type BookLabel } from "./BookBarcodeLabels";
import { updateCatalogIdentity } from "../../lib/catalog-title";
import { normalizeAgeRating } from "../../lib/age-rating";
import { normalizeGenreLabels } from "../../../../shared/catalog-genres";
import { AgeRatingSelect } from "./AgeRatingSelect";
import { ArchivedEditionNotice } from "./ArchivedEditionNotice";
import { CoverFinder } from "./CoverFinder";
import { ExistingEditionEditor } from "./ExistingEditionEditor";
import { SeriesSelector } from "./SeriesSelector";
import { BookConditionSelect } from "./BookConditionSelect";
import { registrationDate } from "../../lib/book-registration-defaults";
import { LookupActivity } from "./LookupActivity";

type Props = {
  data: { shelves: Shelf[] };
  close: () => void;
  run: (
    action: () => PromiseLike<{ error: unknown }>,
    success: string,
  ) => Promise<boolean>;
};
const initial = {
  title: "",
  original_title: "",
  romanized_title: "",
  alternative_titles: "",
  author: "",
  contributors: "",
  series_name: "",
  volume_number: "",
  isbn: "",
  publisher: "",
  publication_date: "",
  imprint: "",
  format: "Physical",
  book_type: "Manga",
  demographic: "",
  age_rating: "",
  themes: "",
  description: "",
  cover_image_url: "",
  genres: "",
  barcode: "",
  shelf: "",
  condition_notes: "",
  acquisition_date: registrationDate(),
};
type FormKey = keyof typeof initial;
type LookupResponse = {
  unsupportedAgeRating?: boolean;
  diagnosticReport?: EnrichmentReport;
  archived?: boolean;
  source: "catalog" | "isbn";
  existingBookId: number | null;
  warnings: string[];
  metadata: Partial<typeof initial> & { binding?: string };
  coverCandidates?: string[];
  sources?: string[];
  fieldSources?: Partial<Record<FormKey, string>>;
  aiFields?: FormKey[];
  reviewFields?: string[];
  usable?: boolean;
  error?: string;
};
type TitleCandidate = {
  id: string;
  source: string;
  title: string;
  subtitle: string;
  coverUrl: string;
  metadata: Partial<typeof initial>;
  coverCandidates: string[];
};

export function CompleteAddVolume({ data, close, run }: Props) {
  const [form, setForm] = useState(() => ({ ...initial, acquisition_date: registrationDate() }));
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [unsupportedAgeRating,setUnsupportedAgeRating] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const [createdLabels, setCreatedLabels] = useState<BookLabel[]>([]);
  const [coverFailed, setCoverFailed] = useState(false);
  const [coverCandidates, setCoverCandidates] = useState<string[]>([]);
  const [coverIndex, setCoverIndex] = useState(0);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState("");
  const [localPreview, setLocalPreview] = useState("");
  const [lookingUp, setLookingUp] = useState(false);
  const [diagnosticReport, setDiagnosticReport] = useState<EnrichmentReport>();
  const [lookupMessage, setLookupMessage] = useState("");
  const [lookupWarnings, setLookupWarnings] = useState<string[]>([]);
  const [lookupSources, setLookupSources] = useState<string[]>([]);
  const [fieldSources, setFieldSources] = useState<Partial<Record<FormKey, string>>>({});
  const [aiFields, setAiFields] = useState<FormKey[]>([]);
  const [reviewFields, setReviewFields] = useState<string[]>([]);
  const [titleSearchAvailable, setTitleSearchAvailable] = useState(false);
  const [lookupSource, setLookupSource] = useState<"catalog" | "isbn" | null>(
    null,
  );
  const [archived, setArchived] = useState(false);
  const [existingBookId, setExistingBookId] = useState<number | null>(null);
  const [titleQuery, setTitleQuery] = useState("");
  const [titleCandidates, setTitleCandidates] = useState<TitleCandidate[]>([]);
  const [searchingTitles, setSearchingTitles] = useState(false);
  const [titleSearchMessage, setTitleSearchMessage] = useState("");
  const lookupVersion = useRef(0);
  const lookupAbort = useRef<AbortController | null>(null);
  const manuallyEdited = useRef(new Set<FormKey>());
  const autoFilled = useRef(new Set<FormKey>());

  useEffect(() => {
    if (!coverFile) {
      setLocalPreview("");
      return;
    }
    const url = URL.createObjectURL(coverFile);
    setLocalPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [coverFile]);

  useEffect(() => () => lookupAbort.current?.abort(), []);

  const update = (key: FormKey, value: string) => {
    manuallyEdited.current.add(key);
    autoFilled.current.delete(key);
    setAiFields((current) => current.filter((item) => item !== key));
    setFieldSources((current) => ({ ...current, [key]: "Manual edit" }));
    setForm((current) => updateCatalogIdentity(current, key, value));
  };
  const normalizeIsbn = (value: string) => value.toUpperCase().replace(/[\s-]/g, "");
  const completeIsbn = (value: string) => {
    const digits = normalizeIsbn(value);
    if (!/^97[89]\d{9}$/.test(digits)) return digits;
    const sum = digits.split("").reduce((total, digit, index) => total + Number(digit) * (index % 2 ? 3 : 1), 0);
    return `${digits}${(10 - (sum % 10)) % 10}`;
  };
  const validIsbn = (value: string) => {
    const normalized = normalizeIsbn(value);
    if (/^97[89]\d{10}$/.test(normalized)) {
      const sum = normalized.slice(0, 12).split("").reduce((total, digit, index) => total + Number(digit) * (index % 2 ? 3 : 1), 0);
      return (10 - (sum % 10)) % 10 === Number(normalized[12]);
    }
    if (/^\d{9}[\dX]$/.test(normalized)) return normalized.split("").reduce((total, digit, index) => total + (digit === "X" ? 10 : Number(digit)) * (10 - index), 0) % 11 === 0;
    return false;
  };
  const updateIsbn = (value: string) => {
    value = normalizeIsbn(value);
    lookupVersion.current++;
    lookupAbort.current?.abort();
    setLookingUp(false);
    setForm((current) => {
      const next = { ...current, isbn: value };
      for (const key of autoFilled.current) next[key] = initial[key];
      autoFilled.current.clear();
      return next;
    });
    setCoverCandidates([]);
    setCoverIndex(0);
    setCoverFailed(false);
    setTitleQuery("");
    setTitleCandidates([]);
    setTitleSearchMessage("");
    setExistingBookId(null);
    setArchived(false);
    setUnsupportedAgeRating(false);
    setLookupSource(null);
    setDiagnosticReport(undefined);
    setLookupMessage("");
    setLookupWarnings([]);
    setLookupSources([]); setFieldSources({}); setAiFields([]); setReviewFields([]); setTitleSearchAvailable(false);
  };
  const clean = (value: string) => value.trim() || null;
  const input =
    "mt-2 w-full rounded-xl border border-[#dfcfbe] bg-[#fffbf5] px-3.5 py-3 text-sm font-normal normal-case text-[#4b301f] outline-none transition placeholder:text-[#b5a18e] focus:border-[#b86a18] focus:ring-4 focus:ring-[#d99b2b]/10 disabled:cursor-not-allowed disabled:opacity-50";
  const label =
    "block text-[10px] font-bold uppercase tracking-[.13em] text-[#795a42]";
  const fields: { key: FormKey; label: string; placeholder: string }[] = [
    {
      key: "original_title",
      label: "Original title",
      placeholder: "Native-language title",
    },
    {
      key: "romanized_title",
      label: "Romanized title",
      placeholder: "Romanized title",
    },
    { key: "publisher", label: "Publisher", placeholder: "Publisher" },
    { key: "publication_date", label: "Publication date", placeholder: "YYYY-MM-DD or year" },
    { key: "imprint", label: "Imprint", placeholder: "Imprint" },
    {
      key: "contributors",
      label: "Contributors",
      placeholder: "Illustrator, translator, editor",
    },
    {
      key: "genres",
      label: "Genres",
      placeholder: "Adventure, Fantasy, Comedy",
    },
    { key: "themes", label: "Themes", placeholder: "Friendship, found family" },
    { key: "demographic", label: "Demographic", placeholder: "e.g. Shonen" },
    { key: "age_rating", label: "Age rating", placeholder: "Choose age rating" },
  ];

  const lookupIsbn = async () => {
    if (lookingUp) return;
    const lookupNumber = completeIsbn(form.isbn);
    if (!validIsbn(lookupNumber)) {
      setLookupMessage("Enter a valid ISBN-10 or ISBN-13. Check the digits and checksum.");
      setLookupSource(null);
      return;
    }
    const version = ++lookupVersion.current;
    lookupAbort.current?.abort();
    const controller = new AbortController();
    lookupAbort.current = controller;
    setLookingUp(true);
    setLookupMessage("");
    setLookupSource(null);
    setExistingBookId(null);
    try {
      const {
        data: { session },
      } = await database().auth.getSession();
      if (!session)
        throw new Error("Your staff session has expired. Sign in again.");
      const response = await fetch("/api/catalog/lookup", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ isbn: lookupNumber, useAi: true }),
        signal: controller.signal,
      });
      const result = (await response.json()) as LookupResponse;
      if (!response.ok)
        throw new Error(result.error || "The ISBN lookup failed.");
      if (version !== lookupVersion.current) return;
      setForm((current) => {
        const next = { ...current };
        for (const key of Object.keys(initial) as FormKey[]) {
          const value = key === "isbn" ? lookupNumber : result.metadata[key];
          if (
            !manuallyEdited.current.has(key) &&
            typeof value === "string" &&
            value.trim()
          ) {
            next[key] = key === "age_rating" ? normalizeAgeRating(value) : value;
            autoFilled.current.add(key);
          }
        }
        if (!manuallyEdited.current.has("format") && result.metadata.binding && result.metadata.format !== "Digital") next.format = result.metadata.binding;
        if (result.metadata.format === "Digital") {
          next.format = "Digital";
          autoFilled.current.add("format");
        }
        return next;
      });
      if (!manuallyEdited.current.has("cover_image_url") && !coverFile) {
        const candidates = [
          ...new Set((result.coverCandidates || []).filter(Boolean)),
        ];
        setCoverCandidates(candidates);
        setCoverIndex(0);
        setCoverFailed(false);
      }
      setUnsupportedAgeRating(result.unsupportedAgeRating === true);
      setExistingBookId(result.existingBookId);
      setArchived(!!result.archived);
      setDiagnosticReport(result.diagnosticReport);
      setLookupSource(result.source);
      setLookupWarnings([...(lookupNumber !== form.isbn ? [`Check the completed ISBN against the book: ${lookupNumber}.`] : []), ...(result.warnings || []).filter(warning => /conflict|omnibus/i.test(warning))]);
      setLookupSources(result.sources || []);
      setFieldSources(result.fieldSources || {});
      setAiFields(result.aiFields || []);
      setReviewFields(result.reviewFields || []);
      setTitleSearchAvailable(!(result.coverCandidates || []).length);
      setTitleQuery(
        String(result.metadata.series_name || result.metadata.title || ""),
      );
      setLookupMessage(
        result.source === "catalog"
          ? "Existing title found. Add the barcode for this new physical copy."
          : "Book details found. Review the imported information before saving.",
      );
    } catch (error) {
      if (
        version === lookupVersion.current &&
        !(error instanceof DOMException && error.name === "AbortError")
      ) {
        const message = error instanceof Error ? error.message : "The ISBN lookup failed.";
        setLookupMessage(message);
        setTitleSearchAvailable(/No catalog metadata|incomplete metadata/i.test(message));
      }
    } finally {
      if (version === lookupVersion.current) {
        setLookingUp(false);
        lookupAbort.current = null;
      }
    }
  };

  const resetLookup = () => {
    updateIsbn("");
    manuallyEdited.current.clear();
    setForm({ ...initial, acquisition_date: registrationDate() });
    setCoverFile(null);
  };

  const clearAiSuggestions = () => {
    setForm((current) => {
      const next = { ...current };
      for (const key of aiFields) if (!manuallyEdited.current.has(key)) next[key] = initial[key];
      return next;
    });
    setFieldSources((current) => {
      const next = { ...current };
      for (const key of aiFields) delete next[key];
      return next;
    });
    setAiFields([]);
  };

  const authorHasFirstAndLast = form.author.trim().split(/\s+/).length >= 2 || /[\u3040-\u30ff\u3400-\u9fff]/u.test(form.author);
  const numericAge = /^\d+$/.test(form.age_rating) ? Number(form.age_rating) : NaN;
  const formValid = Boolean(
    form.title.trim() && authorHasFirstAndLast && normalizeGenreLabels(form.genres).length > 0 && validIsbn(form.isbn) &&
    (!usesReplacementSchema || ["Manga", "Light Novel", "Adult Manga"].includes(form.book_type)) &&
    (usesReplacementSchema || form.barcode.trim()) && form.shelf && [0, 13, 16].includes(numericAge) &&
    (!form.cover_image_url || !coverFailed || Boolean(coverFile)),
  );

  const searchTitles = async () => {
    if (searchingTitles || titleQuery.trim().length < 2) return;
    setSearchingTitles(true);
    setTitleCandidates([]);
    setTitleSearchMessage("");
    try {
      const {
        data: { session },
      } = await database().auth.getSession();
      if (!session)
        throw new Error("Your staff session has expired. Sign in again.");
      const response = await fetch("/api/catalog/lookup", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          action: "title-search",
          isbn: form.isbn,
          query: titleQuery,
        }),
      });
      const result = (await response.json()) as {
        candidates?: TitleCandidate[];
        normalizedQuery?: string;
        error?: string;
      };
      if (!response.ok)
        throw new Error(result.error || "The title search failed.");
      setTitleCandidates(result.candidates || []);
      if (result.normalizedQuery) setTitleQuery(result.normalizedQuery);
      if (!result.candidates?.length)
        setTitleSearchMessage(
          "No manga or light novel matches were found. Try a shorter series title.",
        );
      else if (result.normalizedQuery)
        setTitleSearchMessage(
          `Matches found for the normalized series title “${result.normalizedQuery}”. Review the correct edition before saving.`,
        );
    } catch (error) {
      setTitleSearchMessage(
        error instanceof Error ? error.message : "The title search failed.",
      );
    } finally {
      setSearchingTitles(false);
    }
  };

  const applyTitleCandidate = (candidate: TitleCandidate) => {
    const editionFields = new Set<FormKey>([
      "title",
      "isbn",
      "publisher",
      "imprint",
      "format",
      "volume_number",
    ]);
    setForm((current) => {
      const next = { ...current };
      for (const key of Object.keys(initial) as FormKey[]) {
        const value = candidate.metadata[key];
        const canFill = !current[key].trim() || key === "book_type";
        if (
          !editionFields.has(key) &&
          !manuallyEdited.current.has(key) &&
          canFill &&
          typeof value === "string" &&
          value.trim()
        ) {
          next[key] = value;
          autoFilled.current.add(key);
        }
      }
      return next;
    });
    if (
      !manuallyEdited.current.has("cover_image_url") &&
      !coverFile &&
      (!form.cover_image_url || coverFailed)
    ) {
      const candidates = [
        ...new Set(candidate.coverCandidates.filter(Boolean)),
      ];
      setCoverCandidates(candidates);
      setCoverIndex(0);
      setCoverFailed(false);
      if (candidates[0])
        setForm((current) => ({ ...current, cover_image_url: candidates[0] }));
    }
    setTitleCandidates([]);
    setTitleSearchMessage(
      "Applied the selected matching series details. Review them before saving.",
    );
  };

  const tryNextCover = () => {
    const nextIndex = coverIndex + 1;
    if (nextIndex < coverCandidates.length) {
      const nextUrl = coverCandidates[nextIndex];
      setCoverIndex(nextIndex);
      setCoverFailed(false);
      setForm((current) => ({ ...current, cover_image_url: nextUrl }));
    } else {
      setCoverFailed(true);
      setTitleSearchAvailable(true);
    }
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (submitting) return;
    if (unsupportedAgeRating) { setSubmitError("The source age rating cannot be represented safely. Ask an administrator; do not downgrade the rating."); return; }
    if (form.format === "Digital") { setSubmitError("Scan the ISBN printed on the physical book. This edition is digital."); return; }
    if (archived) { setSubmitError("Restore the archived edition before adding a physical copy."); return; }
    setShowErrors(true);
    if (!formValid) {
      setSubmitError("Check the highlighted required fields and enter a valid ISBN before saving.");
      return;
    }
    setSubmitError("");
    setSubmitting(true);
    try {
    let showCopyLabel = false;
    const ok = await run(
      async () => {
        const result = await saveVolume();
        showCopyLabel = result.showCopyLabel === true;
        if (result.error) {
          const error = result.error as { message?: string };
          setSubmitError(error.message || "Could not save this volume. Please try again.");
        }
        return result;
      },
      existingBookId
        ? "Physical copy added to the catalogue"
        : "Volume added to the catalogue",
    );
    if (ok && !showCopyLabel) close();
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : "Could not save this volume. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const saveVolume = async (): Promise<{ error: unknown; showCopyLabel?: boolean }> => {
        if (!usesReplacementSchema && existingBookId && !form.barcode.trim())
          return {
            error: new Error(
              "Scan or enter the physical-copy barcode before adding this existing title.",
            ),
          };
        let uploadedPath = "";
        let coverUrl = coverFailed && !coverFile ? null : clean(form.cover_image_url);
        if (coverFile && (!existingBookId || usesReplacementSchema)) {
          const extension = (coverFile.name.split(".").pop() || "jpg")
            .toLowerCase()
            .replace(/[^a-z0-9]/g, "");
          uploadedPath = `${crypto.randomUUID()}.${extension}`;
          const uploaded = await database()
            .storage.from("book-covers")
            .upload(uploadedPath, coverFile, {
              contentType: coverFile.type,
              cacheControl: "3600",
              upsert: false,
            });
          if (uploaded.error) return { error: uploaded.error };
          coverUrl = database()
            .storage.from("book-covers")
            .getPublicUrl(uploaded.data.path).data.publicUrl;
        }
        const genres = normalizeGenreLabels(form.genres);
        if (usesReplacementSchema) {
          if (form.format === "Digital") return { error: new Error("This ISBN identifies a digital edition. Enter the ISBN printed on the physical book.") };
          const creatorNames = form.author.split(",").map((name) => name.trim()).filter(Boolean);
          const authorParts = (creatorNames[0] ?? "").split(/\s+/).filter(Boolean);
          const authorFirst = authorParts.shift() ?? "";
          const authorLast = authorParts.join(" ");
          const contributorNames = [form.contributors.trim(), ...creatorNames.slice(1)].filter(Boolean).join(", ");
          const ageRating = Number.parseInt(form.age_rating, 10);
          if (!authorFirst)
            return {
              error: new Error("Enter the credited author name."),
            };
          if (![0, 13, 16].includes(ageRating))
            return {
              error: new Error("Choose Everyone, Teen, or Older Teen."),
            };
          if (!["Manga", "Light Novel", "Adult Manga"].includes(form.book_type))
            return {
              error: new Error(
                "Book type must be Manga, Light Novel, or Adult Manga.",
              ),
            };
          const created = await database().schema("sora_v2").rpc("admin_register_books", {
            p_entries: [{
              title: form.title, author: `${authorFirst} ${authorLast}`,
              book_type: form.book_type, age_rating: ageRating,
              genre: (genres.join(", ") || "General").slice(0,100), isbn: form.isbn,
              shelf_location: form.shelf ? `Shelf A${form.shelf}` : null,
              condition_notes: clean(form.condition_notes),
              cover_image_url: coverUrl,
              metadata: {
              original_title: clean(form.original_title), romanized_title: clean(form.romanized_title), alternative_titles: clean(form.alternative_titles),
              contributors: clean(contributorNames), series_name: clean(form.series_name), volume_number: clean(form.volume_number),
              publisher: clean(form.publisher), publication_date: clean(form.publication_date), imprint: clean(form.imprint), format: form.format,
              demographic: clean(form.demographic), themes: clean(form.themes), description: clean(form.description),
              genres, metadata_sources: lookupSources, field_sources: fieldSources,
              },
              needs_review: reviewFields.length > 0 || aiFields.length > 0,
              acquisition_date: form.acquisition_date,
            }],
          });
          if (created.error) return { error: created.error };
          const labels = created.data as BookLabel[];
          const showCopyLabel = existingBookId !== null || labels.some((label) => label.copy_number > 1);
          if (showCopyLabel) setCreatedLabels(labels);
          return { error: null, showCopyLabel };
        }
        const result = await database().rpc("admin_create_catalog_entry", {
          p_book: {
            title: form.title,
            original_title: form.original_title,
            romanized_title: form.romanized_title,
            author: form.author,
            contributors: form.contributors,
            isbn: form.isbn,
            series_name: form.series_name,
            volume_number: form.volume_number,
            format: form.format,
            publisher: form.publisher,
            imprint: form.imprint,
            book_type: form.book_type,
            demographic: form.demographic,
            themes: form.themes,
            age_rating: form.age_rating,
            description: form.description,
            cover_image_url: coverUrl,
          },
          p_genres: genres,
          p_barcode: clean(form.barcode),
          p_shelf_id: form.shelf ? Number(form.shelf) : null,
          p_condition_notes: clean(form.condition_notes),
        });
        const createdNew = Boolean(
          (result.data as { created_new?: boolean } | null)?.created_new,
        );
        if (uploadedPath && (result.error || !createdNew))
          await database().storage.from("book-covers").remove([uploadedPath]);
        return { error: result.error };
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[100] bg-[#2d190c]/40 backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !submitting) close();
      }}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-volume-title"
        className="absolute right-0 top-0 flex h-[100dvh] w-full max-w-[680px] min-w-0 flex-col overflow-hidden border-l border-[#d89b39] bg-[#fffdf9] shadow-[-20px_0_60px_rgba(67,37,18,.2)]"
      >
        <header className="flex items-center justify-between border-b border-[#eadbc9] bg-[linear-gradient(135deg,#fffaf1,#f8ead4)] px-7 py-5">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[.2em] text-[#b66a3c]">
              Catalogue · New record
            </p>
            <h2
              id="add-volume-title"
              className="mt-1 font-serif text-3xl text-[#54341f]"
            >
              Add a volume
            </h2>
            <p className="mt-1 text-xs text-[#927864]">
              Scan an ISBN to reduce manual cataloging.
            </p>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={close}
            aria-label="Close add volume panel"
            className="rounded-xl p-2.5 hover:bg-[#efe0cd] disabled:opacity-40"
          >
            <X size={20} />
          </button>
        </header>
        {createdLabels.length > 0 ? <div className="flex-1 space-y-4 overflow-y-auto p-7">
          <h3 className="font-serif text-2xl">Book copy added</h3>
          <p className="text-sm">The copy is In Shelf. Print and attach its generated barcode label.</p>
          {createdLabels.map(label => <p key={label.copy_id} className="rounded-xl border border-[#dfcfbe] bg-[#fffaf1] p-4 text-sm"><b>{label.title}</b><br />Copy {label.copy_number} · {label.barcode}</p>)}
          <button type="button" onClick={() => { try { printBookLabels(createdLabels); } catch (error) { setSubmitError(error instanceof Error ? error.message : "Could not print labels."); } }} className="rounded-xl bg-[#a83d12] px-5 py-3 text-xs font-bold text-white">Print barcode label</button>
          {submitError && <p role="alert" className="text-sm text-red-700">{submitError}</p>}
          <button type="button" onClick={close} className="ml-3 inline-flex items-center gap-2 rounded-xl border border-[#dfcfbe] px-5 py-3 text-xs font-bold"><ArrowLeft size={14} />Back to catalogue</button>
        </div> : <form onSubmit={submit} onInvalidCapture={(event) => {
          setShowErrors(true);
          const field = event.target as HTMLInputElement;
          setSubmitError(field.validationMessage || "Please review the required fields.");
          field.scrollIntoView({ block: "center", behavior: "smooth" });
        }} className="min-h-0 flex-1 overflow-y-auto">
          <section className="border-b border-[#eee2d6] bg-[#fffaf1] px-7 py-5">
            <div className="flex items-start gap-3">
              <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#f4dfb7] text-[#a83d12]">
                <BookOpenCheck size={17} />
              </span>
              <div className="min-w-0 flex-1">
                <h3 className="font-serif text-lg text-[#5b3924]">
                  ISBN metadata lookup
                </h3>
                <p className="mt-1 text-[11px] leading-5 text-[#927864]">
                  Retrieve edition data from public book sources, then enrich
                  matching manga metadata.
                </p>
              </div>
            </div>
            <div className="mt-4 flex flex-col gap-2 sm:flex-row">
              <label className="relative flex-1">
                <span className="sr-only">ISBN-10 or ISBN-13</span>
                <ScanLine
                  className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#a17954]"
                  size={18}
                />
                <input
                  autoFocus
                  required
                  value={form.isbn}
                  onChange={(event) => updateIsbn(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      void lookupIsbn();
                    }
                  }}
                  placeholder="Scan or Enter ISBN"
                  className={`${input} mt-0 pl-11 ${showErrors && !validIsbn(completeIsbn(form.isbn)) ? "border-red-600" : ""}`}
                />
              </label>
              <button
                type="button"
                disabled={lookingUp || !validIsbn(completeIsbn(form.isbn))}
                onClick={() => void lookupIsbn()}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#5b3924] px-5 text-xs font-bold text-white transition hover:bg-[#432617] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {lookingUp ? (
                  <LoaderCircle className="animate-spin" size={16} />
                ) : (
                  <Search size={16} />
                )}{" "}
                {lookingUp ? "Looking up…" : "Find book"}
              </button>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" disabled={lookingUp || !validIsbn(completeIsbn(form.isbn))} onClick={() => void lookupIsbn()} className="inline-flex items-center gap-1.5 rounded-lg border border-[#c98a45] px-3 py-2 text-[10px] font-bold text-[#8a481d] disabled:opacity-40"><RefreshCw size={13}/>Retry lookup</button>
              <button type="button" disabled={lookingUp} onClick={resetLookup} className="inline-flex items-center gap-1.5 rounded-lg border border-[#dfcfbe] px-3 py-2 text-[10px] font-bold text-[#795a42]"><RotateCcw size={13}/>Reset lookup</button>
              {aiFields.length > 0 && <button type="button" onClick={clearAiSuggestions} className="rounded-lg border border-amber-300 px-3 py-2 text-[10px] font-bold text-amber-800">Clear AI suggestions</button>}
            </div>
            {lookingUp && <LookupActivity />}
            {form.isbn && !validIsbn(completeIsbn(form.isbn)) && <p className="mt-2 text-[10px] font-semibold text-red-700">Invalid ISBN checksum.</p>}
            {existingBookId && <ExistingEditionEditor bookId={existingBookId} />}
            {archived && existingBookId && <ArchivedEditionNotice title={form.title} author={form.author} cover={form.cover_image_url} isbn={form.isbn} bookId={existingBookId} onRestored={()=>setArchived(false)} />}
            {lookupMessage && !lookupSource && (
              <p
                role="alert"
                className="mt-3 rounded-xl border border-[#d89a82] bg-[#fff4ee] px-3.5 py-3 text-xs leading-5 text-[#9a3515]"
              >
                {lookupMessage}
              </p>
            )}
            <EnrichmentDiagnostics value={diagnosticReport}/>
            {lookupSource && (
              <div className="mt-3 rounded-xl border border-[#dfcfbe] bg-[#fffaf1] px-3.5 py-3 text-xs leading-5 text-[#795a42]" role="status">
                <p className="font-semibold text-[#6f462c]">{lookupSource === "catalog" ? "Existing edition found" : "ISBN lookup complete"}</p>
                {reviewFields.length > 0 ? <p className="mt-1">Please review: {[...new Set(reviewFields)].join(", ")}.</p> : <p className="mt-1">Book details are ready for your review.</p>}
                {lookupWarnings.map(warning => <p key={warning} className="mt-1">{warning}</p>)}
              </div>
            )}
            {titleSearchAvailable && (
              <div className="mt-4 rounded-xl border border-[#e3d1bc] bg-white p-3.5">
                <p className="text-[10px] font-bold uppercase tracking-[.13em] text-[#795a42]">
                  Missing manga or light novel details?
                </p>
                <p className="mt-1 text-[10px] leading-4 text-[#927864]">
                  Search by series title, then choose the correct match. Only
                  blank fields will be filled.
                </p>
                <div className="mt-3 flex gap-2">
                  <input
                    value={titleQuery}
                    onChange={(event) => setTitleQuery(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        void searchTitles();
                      }
                    }}
                    placeholder="Series or alternate title"
                    className={`${input} mt-0 min-w-0`}
                  />
                  <button
                    type="button"
                    disabled={searchingTitles || titleQuery.trim().length < 2}
                    onClick={() => void searchTitles()}
                    className="shrink-0 rounded-xl border border-[#c98a45] px-3 text-xs font-bold text-[#8a481d] disabled:opacity-50"
                  >
                    {searchingTitles ? "Searching…" : "Find matches"}
                  </button>
                </div>
                {titleSearchMessage && (
                  <p className="mt-2 text-[10px] leading-4 text-[#795a42]">
                    {titleSearchMessage}
                  </p>
                )}
                {titleCandidates.length > 0 && (
                  <div className="mt-3 max-h-64 space-y-2 overflow-y-auto">
                    {titleCandidates.map((candidate) => (
                      <button
                        key={candidate.id}
                        type="button"
                        onClick={() => applyTitleCandidate(candidate)}
                        className="flex w-full items-center gap-3 rounded-lg border border-[#eadbc9] p-2 text-left transition hover:border-[#c98a45] hover:bg-[#fff8ed]"
                      >
                        {candidate.coverUrl ? (
                          <img
                            src={candidate.coverUrl}
                            alt=""
                            className="h-16 w-11 shrink-0 rounded object-cover"
                            referrerPolicy="no-referrer"
                          />
                        ) : (
                          <span className="h-16 w-11 shrink-0 rounded bg-[#f2e5d7]" />
                        )}
                        <span className="min-w-0">
                          <strong className="block text-xs text-[#54341f]">
                            {candidate.title}
                          </strong>
                          {candidate.subtitle && (
                            <span className="mt-0.5 block truncate text-[10px] text-[#927864]">
                              {candidate.subtitle}
                            </span>
                          )}
                          <span className="hidden">
                            {candidate.source} ·{" "}
                            {candidate.metadata.book_type || "Book"}
                          </span>
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>
          <section className="grid gap-7 p-7 sm:grid-cols-[150px_1fr]">
            <h3 className="col-span-full font-serif text-lg text-[#5b3924]">Catalog Details</h3>
            <div>
              <p className={`${label} mb-2`}>Cover art</p>
              <div
                className="grid shrink-0 place-items-center overflow-hidden rounded-xl border border-[#dfc69f] bg-[#fffaf1] p-2 shadow-lg"
                style={{ width: 150, height: 225 }}
              >
                {localPreview || (form.cover_image_url && !coverFailed) ? (
                  <img
                    src={localPreview || form.cover_image_url}
                    alt="Full cover preview"
                    className="block min-h-0 min-w-0"
                    style={{
                      width: "100%",
                      height: "100%",
                      objectFit: "contain",
                    }}
                    referrerPolicy="no-referrer"
                    onError={tryNextCover}
                  />
                ) : (
                  <div className="text-center text-[#a17954]">
                    <ImagePlus className="mx-auto mb-2" size={30} />
                    <span className="text-[10px] font-bold uppercase tracking-wider">
                      No cover available
                    </span>
                  </div>
                )}
              </div>
              <p className="mt-2 text-[10px] leading-4 text-[#9d8877]">
                Full image preview · portrait artwork fits best.
              </p>
              {titleSearchAvailable && titleQuery.trim().length >= 2 && (
                <button
                  type="button"
                  disabled={searchingTitles}
                  onClick={() => void searchTitles()}
                  className="mt-3 w-full rounded-lg border border-[#c98a45] px-3 py-2 text-[10px] font-bold text-[#8a481d] disabled:opacity-50"
                >
                  {searchingTitles ? "Finding covers..." : "Find another cover"}
                </button>
              )}
            </div>
            <div className="space-y-4">
              <label className={label}>
                Title *
                <input
                  required
                  value={form.title}
                  onChange={(event) => update("title", event.target.value)}
                  placeholder="e.g. One Piece"
                  className={`${input} ${showErrors && !form.title.trim() ? "border-red-600" : ""}`}
                />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className={label}>
                  Series
                  <SeriesSelector value={form.series_name} bookType={form.book_type} onChange={value => update("series_name", value)} className={input} />
                  <span className="mt-1 text-[10px] font-normal normal-case tracking-normal text-[#856a55]">Use the same verified series name as existing volumes so readers find them together.</span>
                </label>
                <label className={label}>
                  Volume
                  <input
                    value={form.volume_number}
                    onChange={(event) =>
                      update("volume_number", event.target.value)
                    }
                    placeholder="e.g. 104"
                    className={input}
                  />
                </label>
              </div>
              <label className={label}>
                Author *
                <input
                  required
                  value={form.author}
                  onChange={(event) => update("author", event.target.value)}
                  placeholder="Author or creator"
                  className={`${input} ${showErrors && !authorHasFirstAndLast ? "border-red-600" : ""}`}
                />
              </label>
              <label className={label}>
                Cover image URL
                <input
                  type="url"
                  value={form.cover_image_url}
                  onChange={(event) => {
                    const value = event.target.value;
                    setCoverFailed(false);
                    setCoverCandidates(value ? [value] : []);
                    setCoverIndex(0);
                    update("cover_image_url", value);
                  }}
                  placeholder="https://…/cover.jpg"
                  className={input}
                />
              </label>
              <div className="flex items-center gap-3">
                <span className="h-px flex-1 bg-[#e5d7c8]" />
                <span className="text-[9px] font-bold uppercase tracking-widest text-[#a58a74]">
                  or upload
                </span>
                <span className="h-px flex-1 bg-[#e5d7c8]" />
              </div>
              <label
                className={`${label} cursor-pointer rounded-xl border border-dashed border-[#d4a45f] bg-[#fff7e9] p-3 text-center transition hover:bg-[#ffefd3]`}
              >
                <span>
                  {coverFile ? coverFile.name : "Choose JPG, PNG or WebP"}
                </span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="sr-only"
                  onChange={(event) => {
                    const file = event.target.files?.[0] ?? null;
                    if (file && file.size > 5 * 1024 * 1024) {
                      setFileError("Cover image must be 5 MB or smaller.");
                      setCoverFile(null);
                      return;
                    }
                    setFileError("");
                    setCoverFailed(false);
                    setCoverFile(file);
                  }}
                />
              </label>
              {fileError && (
                <p
                  role="alert"
                  className="text-xs font-semibold text-[#a83d12]"
                >
                  {fileError}
                </p>
              )}
              {coverFile && form.cover_image_url && (
                <p className="text-[10px] text-[#927864]">
                  The uploaded image will be used instead of the link.
                </p>
              )}
            </div>
          </section>
          <section className="border-y border-[#eee2d6] bg-[#fcf7ef] px-7 py-6">
            <h3 className="mb-4 font-serif text-lg text-[#5b3924]">
              Manga / Reader Details
            </h3>
            <div className="grid gap-4 sm:grid-cols-2">
              {fields.map((item) => (
                <label key={item.key} className={label}>
                  {item.label}
                  {item.key === "age_rating" ? <AgeRatingSelect
                    value={form.age_rating}
                    onChange={(value) => update("age_rating", value)}
                    className={`${input} ${showErrors && ![0, 13, 16].includes(numericAge) ? "border-red-600" : ""}`}
                    required
                  /> : <input
                    required={item.key === "genres"}
                    value={form[item.key]}
                    onChange={(event) => update(item.key, event.target.value)}
                    placeholder={item.placeholder}
                    className={`${input} ${showErrors && item.key === "genres" && !normalizeGenreLabels(form.genres).length ? "border-red-600" : ""}`}
                  />}
                  {item.key === "genres" && (
                    <span className="mt-1.5 block text-[10px] normal-case tracking-normal text-[#9d8877]">
                      Separate genres with commas.
                    </span>
                  )}
                </label>
              ))}
              <label className={label}>
                Book type
                <select
                  value={form.book_type}
                  onChange={(event) => update("book_type", event.target.value)}
                  className={input}
                >
                  <option>Manga</option>
                  <option>Light Novel</option>
                  {usesReplacementSchema ? <option>Adult Manga</option> : <><option>Novel</option><option>Comic</option><option>Art Book</option><option>Guidebook</option><option>Magazine</option><option>Other</option></>}
                </select>
              </label>
            </div>
            <label className={`${label} mt-4`}>
              Synopsis
              <textarea
                rows={4}
                value={form.description}
                onChange={(event) => update("description", event.target.value)}
                placeholder="Description shown on the book detail screen…"
                className={`${input} resize-y leading-6`}
              />
            </label>
          </section>
          <section className="px-7 py-6">
            <h3 className="mb-4 font-serif text-lg text-[#5b3924]">
              Physical copy{" "}
              <span className="font-sans text-[10px] font-bold uppercase tracking-wider text-[#a58a74]">
                Required
              </span>
            </h3>
            <div className="grid gap-4 sm:grid-cols-2">
              {!usesReplacementSchema && <label className={label}>
                Barcode *
                <input
                  required
                  value={form.barcode}
                  onChange={(event) => update("barcode", event.target.value)}
                  placeholder="Scan the unique physical-copy barcode"
                  className={input}
                />
              </label>}
              <label className={label}>
                Acquisition date *
                <input required type="date" value={form.acquisition_date} onChange={(event) => update("acquisition_date", event.target.value)} className={input}/>
              </label>
              <label className={label}>
                Shelf
                <select
                  value={form.shelf}
                  onChange={(event) => update("shelf", event.target.value)}
                  required={usesReplacementSchema}
                  className={`${input} ${showErrors && !form.shelf ? "border-red-600" : ""}`}
                >
                  <option value="">Select a Main Reading Hall shelf</option>
                  {data.shelves.map((item) => (
                    <option key={item.shelf_id} value={item.shelf_id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className={`${label} mt-4`}>
              Condition
              <BookConditionSelect value={form.condition_notes} onChange={value => update("condition_notes", value)} className={input} />
            </label>
          </section>
          <footer className="sticky bottom-0 flex items-center border-t border-[#e7d7c5] bg-[#fffdf9]/95 px-7 py-5 backdrop-blur">
            {submitError && <p role="alert" className="mr-4 text-xs text-red-700">{submitError}</p>}
            <p className="hidden text-[10px] text-[#98816e] sm:block">
              Review and Save · Verify imported and AI-suggested fields before creating the copy.
            </p>
            <button
              type="submit"
              disabled={submitting}
              className="ml-auto inline-flex min-w-44 items-center justify-center gap-2 rounded-xl bg-[#a83d12] px-5 py-3 text-xs font-bold text-white shadow-lg transition hover:-translate-y-0.5 hover:bg-[#8f320d] disabled:translate-y-0 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting ? (
                <>
                  <LoaderCircle size={16} className="animate-spin" />
                  Creating…
                </>
              ) : (
                <>
                  <Plus size={16} />
                  {existingBookId ? "Add physical copy" : "Create volume"}
                </>
              )}
            </button>
          </footer>
        </form>}
      </aside>
    </div>, document.body
  );
}
