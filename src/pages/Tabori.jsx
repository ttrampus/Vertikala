import { useState, useEffect, useContext, useRef } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ThemeCtx } from "@/lib/ThemeContext";
import { supabase } from "@/lib/supabaseClient";
import { useAuth } from "@/lib/AuthContext";
import { useAdminGuard } from "@/lib/useAdminGuard";
import { uploadToSupabase } from "@/lib/uploadToSupabase";
import { thumbUrl } from "@/lib/thumbs";
import HeroBg from "@/components/HeroBg";
import CardImage from "@/components/CardImage";
import FeaturedImagePicker from "@/components/FeaturedImagePicker";
import StatsSection from "@/components/StatsSection";
import DateField from "@/components/DateField";
import { formatDate } from "@/lib/dates";
import { Trash2, X, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel,
  AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { useBackdropClose } from "@/lib/useBackdropClose";
import Arrow from "@/components/Arrow";

// Razmerja okvirov za sliko tabora: kartica v seznamu in glava podrobnosti.
const CAMP_PREVIEWS = [
  { label: "Kartica", ratio: 512 / 280 },
  { label: "Podrobnosti", ratio: 640 / 260 },
];

const EMPTY_FORM = { title: "", date_from: "", date_to: "", location: "", summary: "", description: "", image_url: "", focal_point: "", pinned: false, pinned_until: "", pin_badge: true };
const FALLBACK_IMAGE = "https://images.unsplash.com/photo-1504280390367-361c6d9f38f4?w=600&q=70";

export default function Tabori() {
  const theme = useContext(ThemeCtx);
  const navigate = useNavigate();
  const { user, isAdmin, profile } = useAuth();
  const adminGuard = useAdminGuard();
  // Pinning is admin/owner only — NOT a camp's own creator (who may still edit
  // the camp). Enforced here in the UI and server-side by the camps_guard_pin
  // trigger, so a crafted API request can never set these columns either.
  const canPin = isAdmin || profile?.is_owner === true;
  // Keep the original pin time so re-saving an already-pinned camp doesn't bump
  // it to the top again.
  const origPinnedAt = useRef(null);
  // datetime-local <-> ISO helpers (the custom-date picker is date-only; the
  // pin then lapses at the end of that day).
  const toLocalInput = (iso) => {
    if (!iso) return "";
    const d = new Date(iso);
    if (isNaN(d)) return "";
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
  };
  const inHours = (h) => toLocalInput(new Date(Date.now() + h * 3600 * 1000).toISOString());
  const fmtSl = (localInput) => {
    if (!localInput) return "";
    const d = new Date(localInput);
    if (isNaN(d)) return "";
    const date = d.toLocaleDateString("sl-SI", { day: "numeric", month: "numeric", year: "numeric" });
    const time = d.toLocaleTimeString("sl-SI", { hour: "2-digit", minute: "2-digit" });
    return `${date} ob ${time}`;
  };

  const [camps, setCamps] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [uploadingImage, setUploadingImage] = useState(false);
  const [detailCamp, setDetailCamp] = useState(null);
  // Kartice taborov na domači strani vodijo sem s ?tabor=<id>.
  const [searchParams] = useSearchParams();
  const openCampId = searchParams.get("tabor");

  useEffect(() => {
    supabase.from("camps").select("*").order("date_from", { ascending: false }).then(({ data }) => {
      setCamps(data || []);
      setLoading(false);
      const linked = openCampId && (data || []).find((c) => c.id === openCampId);
      if (linked) setDetailCamp(linked);
    });
  }, [openCampId]);

  const canManage = (c) => isAdmin || (user && c.created_by_id === user.id);

  const openAddForm = () => {
    if (!adminGuard()) return; // only admins add camps
    setEditingId(null);
    origPinnedAt.current = null;
    setForm(EMPTY_FORM);
    setFormError("");
    setShowForm(true);
  };

  const openEditForm = (c) => {
    if (c.created_by_id !== user?.id && !adminGuard()) return;
    setEditingId(c.id);
    origPinnedAt.current = c.pinned_at || null;
    setForm({
      title: c.title || "",
      date_from: c.date_from || "",
      date_to: c.date_to || "",
      location: c.location || "",
      summary: c.summary || "",
      description: c.description || "",
      image_url: c.image_url || "",
      focal_point: c.focal_point || "",
      pinned: c.pinned_at != null,
      pinned_until: toLocalInput(c.pinned_until),
      pin_badge: c.pinned_badge !== false,
    });
    setFormError("");
    setDetailCamp(null);
    setShowForm(true);
  };

  const handleImageUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingImage(true);
    try {
      const url = await uploadToSupabase(file, "camps");
      // Žarišče velja za točno tisto sliko, ki je bila takrat izbrana —
      // ob novi sliki se vrne na sredino.
      setForm((f) => ({ ...f, image_url: url, focal_point: "" }));
    } catch (err) {
      alert(`Nalaganje ni uspelo: ${err.message}`);
    } finally {
      setUploadingImage(false);
      e.target.value = "";
    }
  };

  const saveCamp = async (e) => {
    e.preventDefault();
    if (!form.title.trim() || !form.date_from) {
      setFormError("Naziv in datum sta obvezna.");
      return;
    }
    setSaving(true);
    setFormError("");
    const payload = {
      title: form.title.trim(),
      date_from: form.date_from,
      date_to: form.date_to || null,
      location: form.location.trim() || null,
      summary: form.summary.trim() || null,
      description: form.description.trim() || null,
      image_url: form.image_url || null,
      focal_point: form.focal_point || null,
    };
    // Only admins/owner write pin columns; everyone else leaves them untouched
    // (the guard trigger would reject the write otherwise).
    if (canPin) {
      payload.pinned_at = form.pinned ? (origPinnedAt.current || new Date().toISOString()) : null;
      payload.pinned_until = form.pinned && form.pinned_until ? new Date(form.pinned_until).toISOString() : null;
      payload.pinned_badge = form.pinned ? form.pin_badge !== false : true;
    }

    if (editingId) {
      const { data, error } = await supabase.from("camps").update(payload).eq("id", editingId).select().single();
      setSaving(false);
      if (error || !data) {
        setFormError(error?.message || "Posodobitev ni uspela.");
        return;
      }
      setCamps((prev) => prev.map((x) => (x.id === editingId ? data : x)));
    } else {
      const { data, error } = await supabase.from("camps").insert({ ...payload, created_by_id: user.id }).select().single();
      setSaving(false);
      if (error || !data) {
        setFormError(error?.message || "Shranjevanje ni uspelo.");
        return;
      }
      setCamps((prev) => [data, ...prev]);
    }
    setShowForm(false);
    setEditingId(null);
    setForm(EMPTY_FORM);
  };

  const deleteCamp = async (c) => {
    if (c.created_by_id !== user?.id && !adminGuard()) return;
    const { error } = await supabase.from("camps").delete().eq("id", c.id);
    if (error) {
      alert("Brisanje ni uspelo: " + error.message);
      return;
    }
    setCamps((prev) => prev.filter((x) => x.id !== c.id));
    setDetailCamp(null);
  };

  const inputStyle = {
    width: "100%", boxSizing: "border-box",
    background: theme.inputBg, border: `1px solid ${theme.border}`,
    borderRadius: "6px", padding: "10px 12px",
    color: theme.text, fontFamily: "var(--font-sans)", fontSize: "14px",
    outline: "none", transition: "border-color 0.2s, background 0.4s",
    colorScheme: theme.isDark ? "dark" : "light",
  };
  const labelStyle = {
    fontFamily: "var(--font-display)", fontWeight: 600,
    fontSize: "11px", letterSpacing: "0.12em", textTransform: "uppercase",
    color: theme.textLow, display: "block", marginBottom: "6px",
  };

  const formatTerm = (c) => {
    const from = formatDate(c.date_from);
    if (!from) return c.date_from;
    if (!c.date_to) return from;
    return `${from} – ${formatDate(c.date_to)}`;
  };

  const detailBackdrop = useBackdropClose(() => setDetailCamp(null));
  const formBackdrop = useBackdropClose(() => !saving && setShowForm(false));

  return (
    <div style={{ background: theme.bg, minHeight: "100vh", color: theme.text, transition: "background 0.4s, color 0.4s" }}>
      {/* Hero */}
      <div style={{ position: "relative", height: "65vh", overflow: "hidden", display: "flex", alignItems: "flex-end" }}>
        <HeroBg src="https://images.unsplash.com/photo-1470770841072-f978cf4d019e?w=1600&q=80" position="center 40%" />
        <div style={{ position: "absolute", inset: 0, background: "linear-gradient(to bottom, rgba(0,0,0,0.15) 0%, rgba(10,10,10,0.95) 100%)" }} />
        <div style={{ position: "relative", zIndex: 1, padding: "0 var(--page-x) 72px", maxWidth: "1100px" }}>
          <div style={{ fontFamily: "var(--font-display)", fontSize: "12px", letterSpacing: "0.3em", textTransform: "uppercase", color: "#E8501A", marginBottom: "16px", opacity: 0, animation: "fadeUp 0.8s 0.3s forwards" }}>Skupaj v gore</div>
          <h1 style={{ fontFamily: "var(--font-display)", fontWeight: 800, fontSize: "clamp(56px, 8vw, 96px)", lineHeight: 0.95, letterSpacing: "-0.01em", margin: "0 0 16px", color: "#fff", opacity: 0, animation: "fadeUp 0.8s 0.5s forwards" }}>Tabori in dogodki</h1>
          <p style={{ fontFamily: "var(--font-sans)", fontWeight: 300, fontSize: "18px", color: "rgba(255,255,255,0.6)", maxWidth: "520px", opacity: 0, animation: "fadeUp 0.8s 0.7s forwards" }}>Klubski tabori, dogodki in večdnevna srečanja</p>
        </div>
      </div>

      <StatsSection theme={theme} items={[{ val: camps.length, label: "Skupaj" }]} />

      <div style={{ maxWidth: "1100px", margin: "0 auto", padding: "56px var(--page-x)" }}>
        <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: "28px" }}>
          {user && (
            <button
              onClick={openAddForm}
              style={{
                background: "#E8501A", color: "#fff", border: "none", cursor: "pointer",
                fontFamily: "var(--font-display)", fontWeight: 700, fontSize: "13px",
                letterSpacing: "0.08em", textTransform: "uppercase", padding: "9px 18px",
                borderRadius: "8px", whiteSpace: "nowrap", transition: "background 0.2s",
              }}
              onMouseEnter={(e) => (e.currentTarget.style.background = "#c73d10")}
              onMouseLeave={(e) => (e.currentTarget.style.background = "#E8501A")}
            >+ Dodaj tabor / dogodek</button>
          )}
        </div>

        {!user && (
          <div style={{ marginBottom: "24px", fontFamily: "var(--font-sans)", fontSize: "13px", color: theme.textLow }}>
            Ste član kluba? <span onClick={() => navigate("/login")} style={{ color: "#E8501A", cursor: "pointer", fontWeight: 600 }}>Prijavite se</span> in dodajte tabor ali dogodek.
          </div>
        )}

        {loading && (
          <div style={{ textAlign: "center", padding: "80px 0", fontFamily: "var(--font-sans)", color: theme.textLow }}>Nalagam…</div>
        )}

        {!loading && camps.length === 0 && (
          <div style={{ textAlign: "center", padding: "80px 0" }}>
            <div style={{ fontFamily: "var(--font-display)", fontSize: "22px", color: theme.textLow }}>Ni taborov ali dogodkov za prikaz</div>
          </div>
        )}

        {!loading && camps.length > 0 && (
          <div style={{ display: "grid", gridTemplateColumns: "var(--col-2)", gap: "28px" }}>
            {camps.map((c) => (
              <div
                key={c.id}
                onClick={() => setDetailCamp(c)}
                style={{ background: theme.bgCard, border: `1px solid ${theme.border}`, borderRadius: "12px", overflow: "hidden", cursor: "pointer", transition: "border-color 0.3s, transform 0.3s, background 0.4s", height: "100%" }}
                onMouseEnter={(e) => { e.currentTarget.style.borderColor = "rgba(232,80,26,0.35)"; e.currentTarget.style.transform = "translateY(-4px)"; }}
                onMouseLeave={(e) => { e.currentTarget.style.borderColor = theme.border; e.currentTarget.style.transform = "translateY(0)"; }}
              >
                <CardImage
                  src={c.image_url ? thumbUrl(c.image_url) : FALLBACK_IMAGE}
                  fallbackSrc={c.image_url || FALLBACK_IMAGE}
                  alt={c.title}
                  focus={c.focal_point}
                  style={{ height: "280px" }}
                >
                  <div style={{ position: "absolute", inset: 0, background: "linear-gradient(to top, rgba(0,0,0,0.75) 0%, transparent 45%)" }} />
                  <span style={{ position: "absolute", top: "16px", left: "16px", background: "rgba(10,10,10,0.75)", backdropFilter: "blur(8px)", color: "#E8501A", fontFamily: "var(--font-display)", fontWeight: 700, fontSize: "12px", letterSpacing: "0.1em", textTransform: "uppercase", padding: "6px 12px", borderRadius: "4px" }}>{formatTerm(c)}</span>
                  <div style={{ position: "absolute", bottom: "20px", left: "24px", right: "24px" }}>
                    <h3 style={{ fontFamily: "var(--font-display)", fontWeight: 800, fontSize: "clamp(24px, 3vw, 30px)", lineHeight: 1.1, color: "#fff", margin: 0 }}>{c.title}</h3>
                    {c.location && <div style={{ fontFamily: "var(--font-sans)", fontSize: "14px", color: "rgba(255,255,255,0.75)", marginTop: "4px" }}>{c.location}</div>}
                  </div>
                </CardImage>
                <div style={{ padding: "24px 28px" }}>
                  {c.summary && <p style={{ fontFamily: "var(--font-sans)", fontSize: "14px", lineHeight: 1.6, color: theme.textMid, margin: "0 0 20px", display: "-webkit-box", WebkitLineClamp: 4, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{c.summary}</p>}
                  <div style={{ display: "flex", justifyContent: "flex-end" }}>
                    <span style={{ fontFamily: "var(--font-display)", fontWeight: 700, fontSize: "13px", letterSpacing: "0.08em", color: "#E8501A", textTransform: "uppercase" }}>Odpri <Arrow /></span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Detail modal */}
      {detailCamp && (
        <div
          {...detailBackdrop}
          style={{ position: "fixed", inset: 0, zIndex: 100, background: "rgba(0,0,0,0.6)", backdropFilter: "blur(3px)", display: "flex", alignItems: "flex-start", justifyContent: "center", padding: "60px 20px", overflowY: "auto" }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ background: theme.bg, border: `1px solid ${theme.border}`, borderRadius: "14px", width: "100%", maxWidth: "640px", overflow: "hidden" }}
          >
            <div style={{ position: "relative" }}>
              <CardImage
                src={detailCamp.image_url ? thumbUrl(detailCamp.image_url) : FALLBACK_IMAGE}
                fallbackSrc={detailCamp.image_url || FALLBACK_IMAGE}
                alt={detailCamp.title}
                focus={detailCamp.focal_point}
                style={{ height: "260px" }}
              />
              <button
                onClick={() => setDetailCamp(null)}
                style={{ position: "absolute", top: "14px", right: "14px", background: "rgba(10,10,10,0.7)", border: "none", borderRadius: "999px", padding: "8px", cursor: "pointer", display: "flex" }}
              ><X className="h-4 w-4" style={{ color: "#fff" }} /></button>
            </div>
            <div style={{ padding: "32px" }}>
              <div style={{ fontFamily: "var(--font-display)", fontWeight: 700, fontSize: "13px", letterSpacing: "0.08em", color: "#E8501A", marginBottom: "10px" }}>{formatTerm(detailCamp)}</div>
              <h2 style={{ fontFamily: "var(--font-display)", fontWeight: 800, fontSize: "32px", lineHeight: 1.1, margin: "0 0 10px", color: theme.text }}>{detailCamp.title}</h2>
              {detailCamp.location && <div style={{ fontFamily: "var(--font-sans)", fontSize: "14px", color: theme.textMid, marginBottom: "20px" }}>{detailCamp.location}</div>}
              {detailCamp.summary && (
                <p style={{ fontFamily: "var(--font-sans)", fontWeight: 500, fontSize: "16px", lineHeight: 1.7, color: theme.text, margin: detailCamp.description ? "0 0 20px" : 0 }}>{detailCamp.summary}</p>
              )}
              {detailCamp.description && (
                <p style={{ fontFamily: "var(--font-sans)", fontSize: "15px", lineHeight: 1.8, color: theme.textMid, margin: 0, whiteSpace: "pre-wrap" }}>{detailCamp.description}</p>
              )}

              {canManage(detailCamp) && (
                <div style={{ display: "flex", gap: "10px", marginTop: "28px", paddingTop: "24px", borderTop: `1px solid ${theme.border}` }}>
                  <button
                    onClick={() => openEditForm(detailCamp)}
                    style={{
                      display: "flex", alignItems: "center", gap: "6px",
                      background: "none", border: `1px solid ${theme.border}`, color: theme.textMid, cursor: "pointer",
                      fontFamily: "var(--font-display)", fontWeight: 700, fontSize: "13px",
                      letterSpacing: "0.08em", textTransform: "uppercase", padding: "10px 18px", borderRadius: "8px",
                    }}
                  ><Pencil className="h-3.5 w-3.5" /> Uredi</button>
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button variant="ghost" size="icon" className="h-9 w-9 text-muted-foreground hover:text-destructive">
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent className="z-[200]">
                      <AlertDialogHeader>
                        <AlertDialogTitle>Izbriši tabor / dogodek?</AlertDialogTitle>
                        <AlertDialogDescription>{detailCamp.title}. Tega dejanja ni mogoče razveljaviti.</AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Prekliči</AlertDialogCancel>
                        <AlertDialogAction onClick={() => deleteCamp(detailCamp)} className="bg-destructive text-destructive-foreground">Izbriši</AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Add/edit camp modal */}
      {showForm && (
        <div
          {...formBackdrop}
          style={{ position: "fixed", inset: 0, zIndex: 100, background: "rgba(0,0,0,0.6)", backdropFilter: "blur(3px)", display: "flex", alignItems: "flex-start", justifyContent: "center", padding: "60px 20px", overflowY: "auto" }}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={saveCamp}
            style={{ background: theme.bg, border: `1px solid ${theme.border}`, borderRadius: "14px", width: "100%", maxWidth: "560px", padding: "32px" }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "24px" }}>
              <h2 style={{ fontFamily: "var(--font-display)", fontWeight: 800, fontSize: "28px", margin: 0 }}>{editingId ? "Uredi tabor / dogodek" : "Dodaj tabor / dogodek"}</h2>
              <button type="button" onClick={() => setShowForm(false)} style={{ background: "none", border: "none", color: theme.textLow, cursor: "pointer", lineHeight: 1, display: "flex", padding: 0 }} aria-label="Zapri"><X size={22} aria-hidden="true" /></button>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "var(--col-2)", gap: "16px" }}>
              <div style={{ gridColumn: "1 / -1" }}>
                <label style={labelStyle}>Naziv *</label>
                <input required placeholder="Poletni tabor Paklenica" value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} style={inputStyle} />
              </div>
              <div>
                <label style={labelStyle}>Datum od *</label>
                <DateField required value={form.date_from} onChange={(v) => setForm((f) => ({ ...f, date_from: v }))} style={inputStyle} />
              </div>
              <div>
                <label style={labelStyle}>Datum do</label>
                <DateField value={form.date_to} onChange={(v) => setForm((f) => ({ ...f, date_to: v }))} style={inputStyle} />
              </div>
              <div style={{ gridColumn: "1 / -1" }}>
                <label style={labelStyle}>Lokacija</label>
                <input placeholder="Paklenica, Hrvaška…" value={form.location} onChange={(e) => setForm((f) => ({ ...f, location: e.target.value }))} style={inputStyle} />
              </div>
              <div style={{ gridColumn: "1 / -1" }}>
                <label style={labelStyle}>Opis</label>
                <textarea rows={2} placeholder="Kratek opis, prikazan na kartici…" value={form.summary} onChange={(e) => setForm((f) => ({ ...f, summary: e.target.value }))} style={{ ...inputStyle, resize: "vertical", fontFamily: "var(--font-sans)" }} />
              </div>
              <div style={{ gridColumn: "1 / -1" }}>
                <label style={labelStyle}>Podrobnosti</label>
                <textarea rows={7} placeholder="Vse ostalo: kje se začne in konča, kaj s seboj, pravila, program… (neobvezno)" value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} style={{ ...inputStyle, resize: "vertical", fontFamily: "var(--font-sans)" }} />
              </div>
              <div style={{ gridColumn: "1 / -1" }}>
                <label style={labelStyle}>Slika</label>
                <FeaturedImagePicker
                  value={form.image_url}
                  focus={form.focal_point}
                  onFocusChange={(v) => setForm((f) => ({ ...f, focal_point: v }))}
                  onRemove={() => setForm((f) => ({ ...f, image_url: "", focal_point: "" }))}
                  onUpload={handleImageUpload}
                  uploading={uploadingImage}
                  previews={CAMP_PREVIEWS}
                />
              </div>
              {canPin && (
                <div style={{ gridColumn: "1 / -1", borderTop: `1px solid ${theme.border}`, paddingTop: "18px", marginTop: "4px" }}>
                  <label style={labelStyle}>Pripni na vrh</label>
                  <label style={{ display: "flex", alignItems: "center", gap: "10px", cursor: "pointer", width: "fit-content" }}>
                    <Switch checked={!!form.pinned} onCheckedChange={(v) => setForm((f) => ({ ...f, pinned: v }))} />
                    <span style={{ fontSize: "13px", fontFamily: "var(--font-sans)", color: theme.textMid }}>
                      {form.pinned ? "Prikazano na vrhu domače strani (z oznako »Aktualno«)" : "Običajen vrstni red (po datumu)"}
                    </span>
                  </label>
                  {form.pinned && (
                    <div style={{ marginTop: "14px", display: "flex", flexDirection: "column", gap: "12px" }}>
                      <label style={{ display: "flex", alignItems: "center", gap: "10px", cursor: "pointer", width: "fit-content" }}>
                        <Switch checked={form.pin_badge !== false} onCheckedChange={(v) => setForm((f) => ({ ...f, pin_badge: v }))} />
                        <span style={{ fontSize: "13px", fontFamily: "var(--font-sans)", color: theme.textMid }}>
                          {form.pin_badge !== false ? "Prikaži oznako »Aktualno«" : "Brez oznake (objava je še vedno na vrhu)"}
                        </span>
                      </label>
                      <div>
                        <div style={{ fontSize: "12px", fontFamily: "var(--font-sans)", fontWeight: 600, color: theme.textLow, marginBottom: "8px" }}>Trajanje</div>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", marginBottom: "10px" }}>
                          {[
                            { label: "Trajno", val: "" },
                            { label: "24 ur", val: inHours(24) },
                            { label: "3 dni", val: inHours(72) },
                            { label: "1 teden", val: inHours(168) },
                          ].map((opt) => {
                            const active = (form.pinned_until || "") === opt.val;
                            return (
                              <button
                                key={opt.label}
                                type="button"
                                onClick={() => setForm((f) => ({ ...f, pinned_until: opt.val }))}
                                style={{
                                  padding: "7px 13px", borderRadius: "7px", fontSize: "12px", fontFamily: "var(--font-sans)", fontWeight: 600, cursor: "pointer",
                                  border: `1px solid ${active ? "#E8501A" : theme.border}`,
                                  background: active ? "#E8501A" : "transparent",
                                  color: active ? "#fff" : theme.textMid,
                                }}
                              >{opt.label}</button>
                            );
                          })}
                        </div>
                        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                          <span style={{ fontSize: "12px", fontFamily: "var(--font-sans)", color: theme.textMid, whiteSpace: "nowrap" }}>Do (po meri):</span>
                          <DateField
                            value={(form.pinned_until || "").slice(0, 10)}
                            onChange={(iso) => setForm((f) => ({ ...f, pinned_until: iso ? `${iso}T23:59` : "" }))}
                            style={{ ...inputStyle, maxWidth: "180px" }}
                          />
                        </div>
                        <p style={{ fontSize: "12px", fontFamily: "var(--font-sans)", color: theme.textLow, marginTop: "8px" }}>
                          {form.pinned_until
                            ? `Pripeto do ${fmtSl(form.pinned_until)} — nato se objava samodejno vrne med ostale po datumu.`
                            : "Objava ostane pripeta, dokler je ročno ne odpnete."}
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {formError && <div style={{ marginTop: "14px", color: "#E8501A", fontSize: "13px", fontFamily: "var(--font-sans)" }}>{formError}</div>}

            <div style={{ display: "flex", gap: "10px", marginTop: "24px" }}>
              <button
                type="submit"
                disabled={saving}
                style={{
                  background: "#E8501A", color: "#fff", border: "none", cursor: saving ? "default" : "pointer",
                  fontFamily: "var(--font-display)", fontWeight: 700, fontSize: "14px",
                  letterSpacing: "0.08em", textTransform: "uppercase", padding: "12px 24px",
                  borderRadius: "8px", opacity: saving ? 0.7 : 1,
                }}
              >{saving ? "Shranjujem…" : "Shrani"}</button>
              <button
                type="button"
                onClick={() => setShowForm(false)}
                style={{
                  background: "none", border: `1px solid ${theme.border}`, color: theme.textMid, cursor: "pointer",
                  fontFamily: "var(--font-display)", fontWeight: 700, fontSize: "14px",
                  letterSpacing: "0.08em", textTransform: "uppercase", padding: "12px 24px", borderRadius: "8px",
                }}
              >Prekliči</button>
            </div>
          </form>
        </div>
      )}

      <style>{`
        @keyframes fadeUp { from { opacity:0; transform:translateY(28px); } to { opacity:1; transform:translateY(0); } }
      `}</style>
    </div>
  );
}
