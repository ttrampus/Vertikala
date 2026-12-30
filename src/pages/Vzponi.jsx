import { useState, useEffect, useContext, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { ThemeCtx } from "@/lib/ThemeContext";
import StatsSection from "@/components/StatsSection";
import { supabase } from "@/lib/supabaseClient";
import { useAuth } from "@/lib/AuthContext";
import { useAdminGuard } from "@/lib/useAdminGuard";
import { thumbUrl } from "@/lib/thumbs";
import { useIsPhone } from "@/lib/useMediaQuery";
import CardImage from "@/components/CardImage";
import HeroBg from "@/components/HeroBg";
import DateField from "@/components/DateField";
import { NameField, NamesField } from "@/components/ClimberNameField";
import { formatDate } from "@/lib/dates";
import { exportAscentsToExcel, ASCENT_TYPES, ROUTE_TYPES, CONDITIONS, ROPE_POSITIONS } from "@/lib/ascentsExcel";
import { normName, normKey, coClimbersOf, peopleOf, involves } from "@/lib/ascentPeople";
import { Trash2, Pencil, Lock, Search, Download, Plus, UserRound, Heart, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel,
  AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { useBackdropClose } from "@/lib/useBackdropClose";
import Arrow from "@/components/Arrow";

const CATEGORIES = [
  { key: "vse", label: "Vsi" },
  { key: "alpinistični", label: "Alpinistični vzponi" },
  { key: "večraztežajne", label: "Večraztežajne smeri" },
  { key: "turni", label: "Turni smuki" },
  { key: "frikanje", label: "Frikanje" },
];

const CATEGORY_LABELS = {
  "alpinistični": "Alpinistični",
  "večraztežajne": "Večraztežajne smeri",
  "turni": "Turni smuki",
  "frikanje": "Frikanje",
};

const EMPTY_FORM = {
  date: "", climber_name: "", co_climber: "", category: "alpinistični",
  region: "", location: "", route_name: "", difficulty: "", altitude: "",
  ascent_type: "", route_type: "", conditions: "", rope_position: "", duration: "",
  notes: "", is_public: true,
};

// Polja klubskega obrazca, ki se na strani ne prikazujejo — samo v izvozu.
const DETAIL_FIELDS = ["region", "ascent_type", "route_type", "conditions", "rope_position", "duration"];

export default function Vzponi() {
  const theme = useContext(ThemeCtx);
  const isPhone = useIsPhone();
  const navigate = useNavigate();
  const { user, profile, isAdmin } = useAuth();
  const adminGuard = useAdminGuard();

  const [ascents, setAscents] = useState([]);
  const [climbPosts, setClimbPosts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState("vse");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState({ col: "date", dir: "desc" });
  // "Moji vzponi": samo vzponi, kjer je prijavljeni plezalec ali soplezalec.
  const [mine, setMine] = useState(false);
  const myName = profile?.display_name?.trim() || "";

  // Add/edit-ascent modal — editingId is null when adding a new one
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  // Vzpon, ki ga je morda že vpisal soplezalec — pokaže se opozorilo, drugi
  // klik na Shrani ga vseeno doda.
  const [duplicate, setDuplicate] = useState(null);
  const formBackdrop = useBackdropClose(() => !saving && setShowForm(false));

  useEffect(() => {
    Promise.all([
      supabase.from("ascents").select("*").order("date", { ascending: false }),
      supabase.from("BlogPost").select("id,title,summary,featured_image,focal_point,author_name,created_date,likes_count,is_public").eq("status", "published").eq("category", "climbs").is("deleted_at", null).order("created_date", { ascending: false }).limit(6),
    ]).then(([ascentsRes, postsRes]) => {
      setAscents(ascentsRes.data || []);
      setClimbPosts(postsRes.data || []);
      setLoading(false);
    });
  }, []);

  // Imena članov za predloge v obrazcu (samo prijavljenim — gl. supabase/member_names.sql).
  const [memberNames, setMemberNames] = useState([]);
  useEffect(() => {
    if (!user) return;
    supabase.rpc("member_names").then(({ data }) => setMemberNames((data || []).map((r) => r.display_name)));
  }, [user]);

  // Predlogi: člani, nato še imena, ki so pri vzponih že vpisana (partnerji, ki
  // niso člani). Pri istem imenu velja zapis iz profila. Samo ime brez
  // priimka ("Veronika") ni predlog — prav takšne zapise hočemo odpraviti.
  const nameSuggestions = useMemo(() => {
    const byKey = new Map(memberNames.map((name) => [normName(name), { name, member: true }]));
    ascents.forEach((a) => [a.climber_name, ...coClimbersOf(a)].forEach((raw) => {
      const name = (raw || "").trim();
      if (name.includes(" ") && !byKey.has(normName(name))) byKey.set(normName(name), { name, member: false });
    }));
    return [...byKey.values()].sort((a, b) => a.name.localeCompare(b.name, "sl"));
  }, [memberNames, ascents]);

  const openForm = () => {
    setEditingId(null);
    setForm({ ...EMPTY_FORM, climber_name: profile?.display_name || "", date: new Date().toISOString().slice(0, 10) });
    setFormError("");
    setDuplicate(null);
    setShowForm(true);
  };

  const openEdit = (a) => {
    if (a.created_by_id !== user?.id && !adminGuard()) return;
    setEditingId(a.id);
    setForm({
      date: a.date || "",
      climber_name: a.climber_name || "",
      co_climber: a.co_climber || "",
      category: a.category || EMPTY_FORM.category,
      location: a.location || "",
      route_name: a.route_name || "",
      difficulty: a.difficulty || "",
      altitude: a.altitude != null ? String(a.altitude) : "",
      ...Object.fromEntries(DETAIL_FIELDS.map((k) => [k, a[k] || ""])),
      notes: a.notes || "",
      is_public: a.is_public !== false,
    });
    setFormError("");
    setDuplicate(null);
    setShowForm(true);
  };

  const saveAscent = async (e) => {
    e.preventDefault();
    if (!form.date || !form.climber_name.trim()) {
      setFormError("Datum in plezalec sta obvezna.");
      return;
    }
    if (!editingId && !duplicate) {
      const dup = findDuplicate();
      if (dup) {
        setDuplicate(dup);
        return;
      }
    }
    setSaving(true);
    setFormError("");
    const payload = {
      date: form.date,
      climber_name: form.climber_name.trim(),
      co_climber: form.co_climber.trim() || null,
      category: form.category,
      location: form.location.trim() || null,
      route_name: form.route_name.trim() || null,
      difficulty: form.difficulty.trim() || null,
      altitude: form.altitude ? parseInt(form.altitude) : null,
      ...Object.fromEntries(DETAIL_FIELDS.map((k) => [k, form[k].trim() || null])),
      notes: form.notes.trim() || null,
      is_public: form.is_public,
    };
    // Editing keeps created_by_id as it was, so the ascent stays its author's.
    const { data, error } = editingId
      ? await supabase.from("ascents").update(payload).eq("id", editingId).select().single()
      : await supabase.from("ascents").insert({ ...payload, created_by_id: user.id }).select().single();
    setSaving(false);
    if (error || !data) {
      setFormError(error?.message || "Shranjevanje ni uspelo.");
      return;
    }
    setAscents((prev) => editingId ? prev.map((x) => (x.id === data.id ? data : x)) : [data, ...prev]);
    setShowForm(false);
    setEditingId(null);
    setForm(EMPTY_FORM);
  };

  // Isti vzpon, vpisan že prej (ponavadi ga je vpisal soplezalec): isti dan in
  // ista smer, ali — če smer ni vpisana — ista ožja lokacija in vsaj eno
  // skupno ime. Več smeri istega dne v istem plezališču ni podvojitev.
  const findDuplicate = () => {
    const route = normKey(form.route_name);
    const people = peopleOf(form);
    return ascents.find((a) => a.date === form.date && (route
      ? normKey(a.route_name) === route
      : normKey(form.location) && normKey(a.location) === normKey(form.location) && peopleOf(a).some((n) => people.includes(n))));
  };

  const deleteAscent = async (a) => {
    if (a.created_by_id !== user?.id && !adminGuard()) return;
    const { error } = await supabase.from("ascents").delete().eq("id", a.id);
    if (error) {
      alert("Brisanje ni uspelo: " + error.message);
      return;
    }
    setAscents((prev) => prev.filter((x) => x.id !== a.id));
  };

  // Same rule as the RLS policies: the author or an admin may edit/delete.
  const canManage = (a) => isAdmin || (user && a.created_by_id === user.id);

  const filtered = ascents.filter((a) => {
    if (activeTab !== "vse" && a.category !== activeTab) return false;
    if (mine && !involves(a, myName)) return false;
    if (search) {
      const q = search.toLowerCase();
      return (
        a.climber_name?.toLowerCase().includes(q) ||
        a.co_climber?.toLowerCase().includes(q) ||
        a.route_name?.toLowerCase().includes(q) ||
        a.location?.toLowerCase().includes(q) ||
        a.region?.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const sorted = [...filtered].sort((a, b) => {
    const dir = sort.dir === "asc" ? 1 : -1;
    let va = a[sort.col], vb = b[sort.col];
    if (sort.col === "date") return (new Date(a.date) - new Date(b.date)) * dir;
    if (sort.col === "altitude") return ((a.altitude || 0) - (b.altitude || 0)) * dir;
    va = (va || "").toString().toLowerCase();
    vb = (vb || "").toString().toLowerCase();
    return va < vb ? -1 * dir : va > vb ? 1 * dir : 0;
  });

  const toggleSort = (col) => {
    setSort((s) => s.col === col ? { col, dir: s.dir === "asc" ? "desc" : "asc" } : { col, dir: col === "date" || col === "altitude" ? "desc" : "asc" });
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
  const selectStyle = { ...inputStyle, background: theme.isDark ? "#1a1a1a" : "#fff", cursor: "pointer" };
  const optionStyle = { background: theme.isDark ? "#1a1a1a" : "#fff", color: theme.text };
  const setField = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  // Spustni seznam za polja obrazca s stalnimi vrednostmi; "—" = ni izbrano.
  const codeSelect = (key, options) => (
    <select value={form[key]} onChange={setField(key)} style={selectStyle}>
      <option value="" style={optionStyle}>—</option>
      {options.map((o) => <option key={o.v} value={o.v} style={optionStyle}>{o.l}</option>)}
    </select>
  );

  return (
    <div style={{ background: theme.bg, minHeight: "100vh", color: theme.text, transition: "background 0.4s, color 0.4s" }}>
      {/* Hero */}
      <div style={{ position: "relative", height: "65vh", overflow: "hidden", display: "flex", alignItems: "flex-end" }}>
        <HeroBg src="https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?w=1600&q=80" position="center 30%" />
        <div style={{ position: "absolute", inset: 0, background: "linear-gradient(to bottom, rgba(0,0,0,0.15) 0%, rgba(10,10,10,0.95) 100%)" }} />
        <div style={{ position: "relative", zIndex: 1, padding: "0 var(--page-x) 72px", maxWidth: "1100px" }}>
          <div style={{ fontFamily: "var(--font-display)", fontSize: "12px", letterSpacing: "0.3em", textTransform: "uppercase", color: "#E8501A", marginBottom: "16px", opacity: 0, animation: "fadeUp 0.8s 0.3s forwards" }}>Dosežki</div>
          <h1 style={{ fontFamily: "var(--font-display)", fontWeight: 800, fontSize: "clamp(56px, 8vw, 96px)", lineHeight: 0.95, letterSpacing: "-0.01em", margin: "0 0 16px", color: "#fff", opacity: 0, animation: "fadeUp 0.8s 0.5s forwards" }}>Vzponi</h1>
          <p style={{ fontFamily: "var(--font-sans)", fontWeight: 300, fontSize: "18px", color: "rgba(255,255,255,0.6)", maxWidth: "520px", opacity: 0, animation: "fadeUp 0.8s 0.7s forwards" }}>Knjiga vzponov članov kluba — alpinistični vzponi, plezalni projekti in gorski smuki</p>
        </div>
      </div>

      {/* Stats */}
      <StatsSection
        theme={theme}
        items={[
          { val: ascents.length, label: "Skupaj" },
          { val: ascents.filter((a) => a.category === "alpinistični").length, label: "Alpinistični" },
          { val: ascents.filter((a) => a.category === "večraztežajne").length, label: "Večraztežajne smeri" },
          { val: ascents.filter((a) => a.category === "turni").length, label: "Turni smuki" },
          { val: ascents.filter((a) => a.category === "frikanje").length, label: "Frikanje" },
        ]}
      />

      {/* Main content */}
      <div className="vzponi-content" style={{ maxWidth: "1100px", margin: "0 auto", padding: "56px var(--page-x)" }}>

        {/* Tabs + Search + Add */}
        <div style={{ background: theme.bgCard, border: `1px solid ${theme.border}`, borderRadius: "16px", padding: "20px 22px", marginBottom: "28px", display: "flex", flexDirection: "column", gap: "18px" }}>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            {CATEGORIES.map((c) => {
              const active = activeTab === c.key;
              return (
                <button
                  key={c.key}
                  onClick={() => setActiveTab(c.key)}
                  style={{
                    background: active ? "#E8501A" : (theme.isDark ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.045)"),
                    border: active ? "1px solid #E8501A" : "1px solid transparent",
                    borderRadius: "999px", padding: "8px 16px", cursor: "pointer",
                    fontFamily: "var(--font-display)", fontWeight: 600,
                    fontSize: "12.5px", letterSpacing: "0.07em", textTransform: "uppercase",
                    color: active ? "#fff" : theme.textMid,
                    transition: "all 0.2s",
                  }}
                  onMouseEnter={(e) => { if (!active) e.currentTarget.style.background = theme.isDark ? "rgba(255,255,255,0.1)" : "rgba(0,0,0,0.07)"; }}
                  onMouseLeave={(e) => { if (!active) e.currentTarget.style.background = theme.isDark ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.045)"; }}
                >{c.label}</button>
              );
            })}
            {/* Deluje skupaj z zavihki. Izvoz v tem načinu je osebni obrazec, tudi z
                vzponi, ki jih je vpisal soplezalec. */}
            {user && myName && (
              <button
                onClick={() => setMine((m) => !m)}
                aria-pressed={mine}
                title="Vzponi, kjer ste plezalec ali soplezalec — izvoz je vaš osebni obrazec"
                style={{
                  marginLeft: "auto", display: "flex", alignItems: "center", gap: "6px",
                  background: mine ? "rgba(232,80,26,0.1)" : "transparent",
                  border: `1px solid ${mine ? "#E8501A" : theme.border}`,
                  borderRadius: "999px", padding: "8px 16px", cursor: "pointer",
                  fontFamily: "var(--font-display)", fontWeight: 600,
                  fontSize: "12.5px", letterSpacing: "0.07em", textTransform: "uppercase",
                  color: mine ? "#E8501A" : theme.textMid,
                  transition: "all 0.2s",
                }}
              ><UserRound size={13} /> Moji vzponi</button>
            )}
          </div>

          <div style={{ height: "1px", background: theme.border }} />

          <div style={{ display: "flex", flexWrap: "wrap", gap: "12px", alignItems: "center", justifyContent: "space-between" }}>
            <div style={{ position: "relative", flex: "1 1 220px", maxWidth: "320px" }}>
              <Search size={15} style={{ position: "absolute", left: "12px", top: "50%", transform: "translateY(-50%)", color: theme.textLow, pointerEvents: "none" }} />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Išči po plezalcu, smeri…"
                style={{
                  background: theme.inputBg, border: `1px solid ${theme.border}`,
                  borderRadius: "8px", padding: "9px 14px 9px 36px", width: "100%", boxSizing: "border-box",
                  color: theme.text, fontFamily: "var(--font-sans)", fontSize: "13px",
                  outline: "none", transition: "border-color 0.2s, background 0.4s",
                }}
                onFocus={(e) => (e.target.style.borderColor = "rgba(232,80,26,0.5)")}
                onBlur={(e) => (e.target.style.borderColor = theme.border)}
              />
            </div>
            {/* Izvoz in dodajanje samo za prijavljene člane — izvoz vsebuje tudi
                polja klubskega obrazca, ki na strani niso prikazana. */}
            {user && (
              <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
                <button
                  onClick={() => exportAscentsToExcel(sorted, mine ? myName : null)}
                  disabled={sorted.length === 0}
                  style={{
                    display: "flex", alignItems: "center", gap: "7px",
                    background: "transparent", color: theme.textMid, border: `1px solid ${theme.border}`,
                    cursor: sorted.length === 0 ? "default" : "pointer", opacity: sorted.length === 0 ? 0.5 : 1,
                    fontFamily: "var(--font-display)", fontWeight: 700, fontSize: "13px",
                    letterSpacing: "0.08em", textTransform: "uppercase", padding: "9px 18px",
                    borderRadius: "8px", whiteSpace: "nowrap", transition: "border-color 0.2s, color 0.2s",
                  }}
                  onMouseEnter={(e) => { if (sorted.length) { e.currentTarget.style.borderColor = "#E8501A"; e.currentTarget.style.color = "#E8501A"; } }}
                  onMouseLeave={(e) => { e.currentTarget.style.borderColor = theme.border; e.currentTarget.style.color = theme.textMid; }}
                ><Download size={14} /> Izvozi v Excel</button>
                <button
                  onClick={openForm}
                  style={{
                    display: "flex", alignItems: "center", gap: "6px",
                    background: "#E8501A", color: "#fff", border: "none", cursor: "pointer",
                    fontFamily: "var(--font-display)", fontWeight: 700, fontSize: "13px",
                    letterSpacing: "0.08em", textTransform: "uppercase", padding: "9px 18px",
                    borderRadius: "8px", whiteSpace: "nowrap", transition: "background 0.2s",
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.background = "#c73d10")}
                  onMouseLeave={(e) => (e.currentTarget.style.background = "#E8501A")}
                ><Plus size={15} /> Dodaj vzpon</button>
              </div>
            )}
          </div>
        </div>

        {!user && (
          <div style={{ marginBottom: "24px", fontFamily: "var(--font-sans)", fontSize: "13px", color: theme.textLow }}>
            Ste član kluba? <span onClick={() => navigate("/login")} style={{ color: "#E8501A", cursor: "pointer", fontWeight: 600 }}>Prijavite se</span>, da dodate svoje vzpone ali jih izvozite v Excel.
          </div>
        )}

        {loading && (
          <div style={{ textAlign: "center", padding: "80px 0", fontFamily: "var(--font-sans)", color: theme.textLow }}>Nalagam…</div>
        )}

        {!loading && sorted.length === 0 && (
          <div style={{ textAlign: "center", padding: "80px 0" }}>
            <div style={{ fontFamily: "var(--font-display)", fontSize: "22px", color: theme.textLow }}>Ni vzponov za prikaz</div>
          </div>
        )}

        {/* Vzponi: tabela na širokih zaslonih, kartice na telefonu — pet
            stolpcev se v 390 px ne stlači, vodoravno drsenje pa skrije prav
            imena, po katerih se bere. */}
        {!loading && sorted.length > 0 && (isPhone ? (
          <AscentCards
            rows={sorted}
            theme={theme}
            sort={sort}
            onSort={toggleSort}
            canManage={canManage}
            onEdit={openEdit}
            onDelete={deleteAscent}
          />
        ) : (
          <AscentTable
            rows={sorted}
            theme={theme}
            sort={sort}
            onSort={toggleSort}
            canManage={canManage}
            onEdit={openEdit}
            onDelete={deleteAscent}
          />
        ))}
      </div>

      {/* Blog posts from climbs category — long-form stories & reports */}
      {climbPosts.length > 0 && (
        <div className="vzponi-stories" style={{ maxWidth: "1100px", margin: "0 auto", padding: "0 var(--page-x) 80px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "16px", marginBottom: "32px" }}>
            <h2 style={{ fontFamily: "var(--font-display)", fontWeight: 800, fontSize: "28px", letterSpacing: "-0.01em", margin: 0, whiteSpace: "nowrap" }}>Zgodbe & poročila</h2>
            <div style={{ flex: 1, height: "1px", background: theme.border }} />
            <span style={{ fontFamily: "var(--font-sans)", fontSize: "12px", color: theme.textLow, whiteSpace: "nowrap" }}>daljša poročila o vzponih</span>
          </div>
          <div className="vzponi-posts-grid" style={{ display: "grid", gridTemplateColumns: "var(--col-3)", gap: "20px" }}>
            {climbPosts.map((post) => (
              <div
                key={post.id}
                onClick={() => navigate(`/post/${post.id}`)}
                style={{
                  background: theme.isDark ? "rgba(255,255,255,0.03)" : "rgba(0,0,0,0.025)",
                  border: `1px solid ${theme.border}`,
                  borderRadius: "10px",
                  overflow: "hidden",
                  cursor: "pointer",
                  transition: "border-color 0.2s, transform 0.2s",
                }}
                onMouseEnter={e => { e.currentTarget.style.borderColor = "rgba(232,80,26,0.4)"; e.currentTarget.style.transform = "translateY(-3px)"; }}
                onMouseLeave={e => { e.currentTarget.style.borderColor = theme.border; e.currentTarget.style.transform = "translateY(0)"; }}
              >
                <CardImage
                  src={post.featured_image ? thumbUrl(post.featured_image) : "https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?w=400&q=70"}
                  fallbackSrc={post.featured_image}
                  focus={post.focal_point}
                  style={{ height: "160px" }}
                >
                  <div style={{ position: "absolute", inset: 0, background: "linear-gradient(to top, rgba(0,0,0,0.5) 0%, transparent 60%)" }} />
                </CardImage>
                <div style={{ padding: "16px 18px" }}>
                  <div style={{ fontFamily: "var(--font-sans)", fontSize: "11px", color: theme.textLow, marginBottom: "6px" }}>
                    {formatDate(post.created_date)}
                  </div>
                  <h3 style={{ fontFamily: "var(--font-display)", fontWeight: 700, fontSize: "18px", lineHeight: 1.2, color: theme.text, margin: "0 0 6px" }}>{post.title}</h3>
                  {post.is_public === false && (
                    <span style={{ display: "inline-flex", alignItems: "center", gap: "4px", marginBottom: "6px", fontFamily: "var(--font-display)", fontWeight: 700, fontSize: "10px", letterSpacing: "0.05em", textTransform: "uppercase", background: theme.isDark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)", color: theme.textLow, padding: "2px 7px", borderRadius: "999px" }}>
                      <Lock size={9} /> Zasebno
                    </span>
                  )}
                  {post.summary && (
                    <p style={{ fontFamily: "var(--font-sans)", fontSize: "12px", color: theme.textMid, lineHeight: 1.5, margin: "0 0 12px", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{post.summary}</p>
                  )}
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span style={{ fontFamily: "var(--font-sans)", fontSize: "11px", color: theme.textLow }}>{post.author_name || "Član"} · <Heart size={10} fill="currentColor" strokeWidth={0} style={{ display: 'inline', verticalAlign: '-1px' }} aria-label="všečki" /> {post.likes_count || 0}</span>
                    <span style={{ fontFamily: "var(--font-display)", fontWeight: 700, fontSize: "12px", letterSpacing: "0.08em", color: "#E8501A", textTransform: "uppercase" }}>Preberi <Arrow /></span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Add ascent modal */}
      {showForm && (
        <div
          {...formBackdrop}
          style={{ position: "fixed", inset: 0, zIndex: 100, background: "rgba(0,0,0,0.6)", backdropFilter: "blur(3px)", display: "flex", alignItems: "flex-start", justifyContent: "center", padding: "60px 20px", overflowY: "auto" }}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={saveAscent}
            style={{ background: theme.bg, border: `1px solid ${theme.border}`, borderRadius: "14px", width: "100%", maxWidth: "560px", padding: "32px" }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "24px" }}>
              <h2 style={{ fontFamily: "var(--font-display)", fontWeight: 800, fontSize: "28px", margin: 0 }}>{editingId ? "Uredi vzpon" : "Dodaj vzpon"}</h2>
              <button type="button" onClick={() => setShowForm(false)} style={{ background: "none", border: "none", color: theme.textLow, cursor: "pointer", lineHeight: 1, display: "flex", padding: 0 }} aria-label="Zapri"><X size={22} aria-hidden="true" /></button>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "var(--col-2)", gap: "16px" }}>
              <div>
                <label style={labelStyle}>Datum *</label>
                <DateField required value={form.date} onChange={(v) => setForm((f) => ({ ...f, date: v }))} style={inputStyle} />
              </div>
              <div>
                <label style={labelStyle}>Plezalec *</label>
                <NameField required placeholder="Ime Priimek" value={form.climber_name} onChange={(v) => setForm((f) => ({ ...f, climber_name: v }))} suggestions={nameSuggestions} theme={theme} style={inputStyle} />
              </div>
              <div>
                <label style={labelStyle}>Soplezalec</label>
                <NamesField placeholder="Začnite tipkati ime…" value={form.co_climber} onChange={(v) => setForm((f) => ({ ...f, co_climber: v }))} suggestions={nameSuggestions} theme={theme} style={inputStyle} />
              </div>
              <div>
                <label style={labelStyle}>Kategorija *</label>
                {/* Turni smuk je v klubskem obrazcu vrsta vzpona — predizpolni jo, če je še prazna. */}
                <select
                  value={form.category}
                  onChange={(e) => {
                    const category = e.target.value;
                    setForm((f) => ({ ...f, category, ascent_type: category === "turni" && !f.ascent_type ? "Turni smuk" : f.ascent_type }));
                  }}
                  style={selectStyle}
                >
                  {[
                    { v: "alpinistični", l: "Alpinistični vzponi" },
                    { v: "večraztežajne", l: "Večraztežajne smeri" },
                    { v: "turni", l: "Turni smuki" },
                    { v: "frikanje", l: "Frikanje" },
                  ].map((o) => (
                    <option key={o.v} value={o.v} style={optionStyle}>{o.l}</option>
                  ))}
                </select>
              </div>
              <div>
                <label style={labelStyle}>Širša lokacija</label>
                <input placeholder="npr. KSA, Julijske alpe" value={form.region} onChange={setField("region")} style={inputStyle} />
              </div>
              <div>
                <label style={labelStyle}>Ožja lokacija</label>
                <input placeholder="Gora, stena, vrh — npr. Planjava" value={form.location} onChange={setField("location")} style={inputStyle} />
              </div>
              <div>
                <label style={labelStyle}>Ime smeri</label>
                <input placeholder="npr. Jugozahodni raz" value={form.route_name} onChange={setField("route_name")} style={inputStyle} />
              </div>
              <div>
                <label style={labelStyle}>Ocena</label>
                <input placeholder="npr. V/IV ali 7a+" value={form.difficulty} onChange={setField("difficulty")} style={inputStyle} />
              </div>
              <div>
                <label style={labelStyle}>Višina smeri (m)</label>
                <input type="number" min="0" placeholder="npr. 300" value={form.altitude} onChange={setField("altitude")} style={inputStyle} />
              </div>
              <div>
                <label style={labelStyle}>Čas vzpona</label>
                <input placeholder="npr. 5h30min" value={form.duration} onChange={setField("duration")} style={inputStyle} />
              </div>

              {/* Preostala polja klubskega obrazca "Pregled alpinističnih vzponov". */}
              <div style={{ gridColumn: "1 / -1", marginTop: "6px" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                  <span style={{ ...labelStyle, marginBottom: 0, color: theme.text, whiteSpace: "nowrap" }}>Za klubski obrazec</span>
                  <div style={{ flex: 1, height: "1px", background: theme.border }} />
                </div>
                <p style={{ margin: "6px 0 0", fontFamily: "var(--font-sans)", fontSize: "12px", color: theme.textLow }}>
                  Na strani niso prikazana, so pa v izvozu v Excel.
                </p>
              </div>
              <div>
                <label style={labelStyle}>Vrsta vzpona</label>
                {codeSelect("ascent_type", ASCENT_TYPES)}
              </div>
              <div>
                <label style={labelStyle}>Vrsta smeri</label>
                {codeSelect("route_type", ROUTE_TYPES)}
              </div>
              <div>
                <label style={labelStyle}>Tip vzpona</label>
                {codeSelect("conditions", CONDITIONS)}
              </div>
              <div>
                <label style={labelStyle}>Mesto v navezi</label>
                {codeSelect("rope_position", ROPE_POSITIONS)}
              </div>
              <div style={{ gridColumn: "1 / -1" }}>
                <label style={labelStyle}>Komentar</label>
                <input placeholder="Neobvezno" value={form.notes} onChange={setField("notes")} style={inputStyle} />
              </div>
              <label style={{ gridColumn: "1 / -1", display: "flex", alignItems: "center", gap: "10px", cursor: "pointer", marginTop: "4px" }}>
                <input type="checkbox" checked={form.is_public} onChange={(e) => setForm((f) => ({ ...f, is_public: e.target.checked }))} style={{ width: "16px", height: "16px", accentColor: "#E8501A", cursor: "pointer" }} />
                <span style={{ fontFamily: "var(--font-sans)", fontSize: "13px", color: theme.textMid }}>
                  {form.is_public ? "Javno viden vsem obiskovalcem" : "Viden samo prijavljenim članom"}
                </span>
              </label>
            </div>

            {formError && (
              <div style={{ marginTop: "16px", fontFamily: "var(--font-sans)", fontSize: "13px", color: "#ef4444" }}>{formError}</div>
            )}

            {duplicate && (
              <div style={{ marginTop: "16px", padding: "12px 14px", borderRadius: "8px", border: "1px solid rgba(232,80,26,0.35)", background: "rgba(232,80,26,0.07)", fontFamily: "var(--font-sans)", fontSize: "13px", lineHeight: 1.5, color: theme.text }}>
                <div style={{ fontWeight: 600 }}>Ta vzpon je morda že vpisan</div>
                <div style={{ marginTop: "2px" }}>
                  {formatDate(duplicate.date)} · {duplicate.climber_name}{duplicate.co_climber ? ` / ${duplicate.co_climber}` : ""}
                  {(duplicate.location || duplicate.route_name) && ` · ${[duplicate.location, duplicate.route_name].filter(Boolean).join(" — ")}`}
                </div>
                <div style={{ marginTop: "6px", color: theme.textMid }}>
                  Če ste plezali skupaj, ga ni treba vpisati še enkrat — med Moji vzponi in v vašem izvozu je tudi, kadar ste soplezalec.
                </div>
              </div>
            )}

            <div style={{ display: "flex", gap: "10px", marginTop: "24px" }}>
              <button type="submit" disabled={saving} style={{ background: saving ? "#7a2c0d" : "#E8501A", color: "#fff", border: "none", cursor: saving ? "default" : "pointer", fontFamily: "var(--font-display)", fontWeight: 700, fontSize: "14px", letterSpacing: "0.08em", textTransform: "uppercase", padding: "12px 28px", borderRadius: "8px" }}>
                {saving ? "Shranjujem…" : editingId ? "Shrani spremembe" : duplicate ? "Vseeno dodaj" : "Shrani vzpon"}
              </button>
              <button type="button" onClick={() => setShowForm(false)} style={{ background: "none", border: `1px solid ${theme.border}`, color: theme.text, cursor: "pointer", fontFamily: "var(--font-display)", fontWeight: 600, fontSize: "13px", letterSpacing: "0.08em", textTransform: "uppercase", padding: "12px 24px", borderRadius: "8px" }}>Prekliči</button>
            </div>
          </form>
        </div>
      )}

      <style>{`
        @keyframes fadeUp { from { opacity: 0; transform: translateY(20px); } to { opacity: 1; transform: translateY(0); } }
        /* Vseh sedem stolpcev potrebuje ~850 px; pod tem tabela zdrsne vstran
           in skrije gumba Uredi/Izbriši. Kategorija in višina se umakneta prvi
           (kategorija je vidna tudi v zavihkih zgoraj). */
        @media (max-width: 1024px) {
          .vzponi-table th.col-opt, .vzponi-table td.col-opt { display: none; }
        }
        @media (max-width: 900px) {
          .vzponi-hero { padding: 0 24px 48px !important; }
        }
        @media (max-width: 768px) {
          .vzponi-posts-grid { grid-template-columns: 1fr !important; }
          .vzponi-content { padding: 40px 24px !important; }
          .vzponi-stories { padding: 0 24px 60px !important; }
        }
      `}</style>
    </div>
  );
}



// Gumba Uredi in Izbriši ob vzponu, ki ga sme prijavljeni urejati (avtor ali
// admin). Enaka v tabeli in na karticah, zato na enem mestu.
function AscentActions({ a, onEdit, onDelete }) {
  return (
    <div style={{ display: "inline-flex", alignItems: "center", gap: "2px" }}>
      <Button
        variant="ghost" size="icon" title="Uredi" aria-label="Uredi vzpon"
        onClick={() => onEdit(a)}
        className="h-8 w-8 text-muted-foreground hover:text-[#E8501A]"
      >
        <Pencil className="h-4 w-4" />
      </Button>
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button variant="ghost" size="icon" title="Izbriši" aria-label="Izbriši vzpon" className="h-8 w-8 text-muted-foreground hover:text-destructive">
            <Trash2 className="h-4 w-4" />
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Izbriši vzpon?</AlertDialogTitle>
            <AlertDialogDescription>
              {a.climber_name}{(a.location || a.route_name) ? ` — ${a.location || a.route_name}` : ""}. Tega dejanja ni mogoče razveljaviti.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Prekliči</AlertDialogCancel>
            <AlertDialogAction onClick={() => onDelete(a)} className="bg-destructive text-destructive-foreground">Izbriši</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

// Zožena, velike črke — kot ostala besedila v tabeli; skupni PrivateBadge je
// v pisavi Inter in bi tu izstopal.
function PrivatePill({ theme }) {
  return (
    <span
      title="Vidno samo prijavljenim članom"
      style={{
        display: "inline-flex", alignItems: "center", gap: "3px", flexShrink: 0,
        fontFamily: "var(--font-display)", fontWeight: 700, fontSize: "10px",
        letterSpacing: "0.05em", textTransform: "uppercase",
        background: theme.isDark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)",
        color: theme.textLow, padding: "2px 7px", borderRadius: "999px",
      }}
    ><Lock size={9} /> Zasebno</span>
  );
}

const gradeBadge = { fontFamily: "var(--font-display)", fontWeight: 700, fontSize: "12px", letterSpacing: "0.06em", background: "rgba(232,80,26,0.12)", color: "#E8501A", padding: "3px 10px", borderRadius: "4px", whiteSpace: "nowrap" };

// Ista vsebina kot AscentTable, zložena v kartice: na telefonu je sedem
// stolpcev neberljivih, tabela pa bi se morala vleči vodoravno. Razvrščanje je
// tu v spustnem seznamu, ker ni glav stolpcev, na katere bi se dalo klikniti.
// Polja klubskega obrazca (širša lokacija, vrsta vzpona … komentar) se na
// strani ne prikazujejo — so samo v izvozu v Excel.
function AscentCards({ rows, theme, sort, onSort, canManage, onEdit, onDelete }) {
  const SORTABLE = [
    { col: "date", label: "Datum" },
    { col: "climber_name", label: "Plezalec" },
    { col: "category", label: "Kategorija" },
    { col: "location", label: "Ožja lokacija" },
    { col: "route_name", label: "Ime smeri" },
    { col: "difficulty", label: "Ocena" },
    { col: "altitude", label: "Višina smeri" },
  ];
  const label = (t) => ({ fontFamily: "var(--font-display)", fontWeight: 700, fontSize: "10px", letterSpacing: "0.1em", textTransform: "uppercase", color: theme.textLow, ...t });

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "14px" }}>
        <span style={label()}>Razvrsti</span>
        <select
          value={sort.col}
          onChange={(e) => onSort(e.target.value)}
          aria-label="Razvrsti vzpone"
          style={{
            flex: 1, minWidth: 0, padding: "8px 10px", borderRadius: "8px",
            border: `1px solid ${theme.border}`, background: theme.bgCard, color: theme.text,
            fontFamily: "var(--font-sans)", fontSize: "14px",
          }}
        >
          {SORTABLE.map((s) => <option key={s.col} value={s.col}>{s.label}</option>)}
        </select>
        <button
          type="button"
          onClick={() => onSort(sort.col)}
          aria-label={sort.dir === "asc" ? "Naraščajoče" : "Padajoče"}
          style={{
            padding: "8px 12px", borderRadius: "8px", border: `1px solid ${theme.border}`,
            background: theme.bgCard, color: theme.text, cursor: "pointer", fontSize: "14px",
          }}
        >{sort.dir === "asc" ? "▲" : "▼"}</button>
      </div>

      <div style={{ display: "grid", gap: "10px" }}>
        {rows.map((a) => (
          <div key={a.id} style={{ background: theme.bgCard, border: `1px solid ${theme.border}`, borderRadius: "10px", padding: "14px 16px" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", minHeight: "32px" }}>
              <span style={{ fontFamily: "var(--font-display)", fontWeight: 700, fontSize: "13px", letterSpacing: "0.04em", color: "#E8501A" }}>
                {formatDate(a.date)}
              </span>
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                {a.difficulty && <span style={gradeBadge}>{a.difficulty}</span>}
                {canManage(a) && <AscentActions a={a} onEdit={onEdit} onDelete={onDelete} />}
              </div>
            </div>

            <div style={{ fontFamily: "var(--font-sans)", fontSize: "15px", fontWeight: 600, color: theme.text, marginTop: "4px", display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
              <span>{a.climber_name}{a.co_climber ? ` / ${a.co_climber}` : ""}</span>
              {a.is_public === false && <PrivatePill theme={theme} />}
            </div>

            {(a.location || a.route_name) && (
              <div style={{ fontFamily: "var(--font-sans)", fontSize: "14px", color: theme.textMid, marginTop: "3px" }}>
                {a.location && <span style={{ color: theme.text }}>{a.location}</span>}
                {a.location && a.route_name && <span style={{ color: theme.textLow }}> — </span>}
                {a.route_name}
              </div>
            )}

            <div style={{ display: "flex", alignItems: "center", gap: "10px", marginTop: "8px", flexWrap: "wrap" }}>
              <span style={label({ fontSize: "11px" })}>{CATEGORY_LABELS[a.category] || a.category}</span>
              {a.altitude != null && (
                <>
                  <span style={label({ fontSize: "11px" })}>·</span>
                  <span style={label({ fontSize: "11px" })}>{a.altitude} m</span>
                </>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// Stolpci so tisti, ki jih klub želi na strani: Datum, Plezalec/Soplezalec,
// Kategorija, Ožja lokacija, Ime smeri, Ocena, Višina smeri. Ostala polja
// klubskega obrazca so samo v izvozu v Excel.
function AscentTable({ rows, theme, sort, onSort, canManage, onEdit, onDelete }) {
  const arrow = (col) => sort.col === col ? (sort.dir === "asc" ? " ▲" : " ▼") : "";
  const th = (col, label, extraClass = "") => (
    <th
      className={extraClass}
      onClick={() => onSort(col)}
      style={{
        textAlign: "left", padding: "12px 12px", cursor: "pointer", userSelect: "none",
        fontFamily: "var(--font-display)", fontWeight: 700, fontSize: "12px",
        letterSpacing: "0.1em", textTransform: "uppercase",
        color: sort.col === col ? "#E8501A" : theme.textLow,
        borderBottom: `2px solid ${theme.border}`, whiteSpace: "nowrap",
      }}
    >{label}{arrow(col)}</th>
  );

  const td = { padding: "13px 12px", fontFamily: "var(--font-sans)", fontSize: "14px", borderBottom: `1px solid ${theme.border}`, verticalAlign: "top" };

  return (
    <div style={{ overflowX: "auto" }}>
      <table className="vzponi-table" style={{ width: "100%", borderCollapse: "collapse", minWidth: "640px" }}>
        <thead>
          <tr>
            {th("date", "Datum")}
            {th("climber_name", "Plezalec / Soplezalec")}
            {th("category", "Kategorija", "col-opt")}
            {th("location", "Ožja lokacija")}
            {th("route_name", "Ime smeri")}
            {th("difficulty", "Ocena")}
            {th("altitude", "Višina smeri", "col-opt")}
            <th style={{ borderBottom: `2px solid ${theme.border}`, width: "72px" }} />
          </tr>
        </thead>
        <tbody>
          {rows.map((a) => (
            <tr
              key={a.id}
              style={{ transition: "background 0.15s" }}
              onMouseEnter={(e) => (e.currentTarget.style.background = theme.isDark ? "rgba(255,255,255,0.03)" : "rgba(0,0,0,0.02)")}
              onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
            >
              <td style={{ ...td, whiteSpace: "nowrap", color: "#E8501A", fontFamily: "var(--font-display)", fontWeight: 700, fontSize: "13px", letterSpacing: "0.04em" }}>
                {formatDate(a.date)}
              </td>
              <td style={{ ...td, fontWeight: 600, color: theme.text }}>
                <span style={{ display: "inline-flex", alignItems: "center", flexWrap: "wrap", gap: "4px 8px" }}>
                  <span>{a.climber_name}{a.co_climber ? ` / ${a.co_climber}` : ""}</span>
                  {a.is_public === false && <PrivatePill theme={theme} />}
                </span>
              </td>
              <td className="col-opt" style={{ ...td, color: theme.textMid }}>{CATEGORY_LABELS[a.category] || a.category}</td>
              <td style={{ ...td, color: theme.text, fontWeight: 500 }}>{a.location}</td>
              <td style={{ ...td, color: theme.textMid }}>{a.route_name}</td>
              <td style={td}>
                {a.difficulty && <span style={gradeBadge}>{a.difficulty}</span>}
              </td>
              <td className="col-opt" style={{ ...td, color: theme.textMid, whiteSpace: "nowrap" }}>
                {a.altitude != null && `${a.altitude} m`}
              </td>
              <td style={{ ...td, padding: "8px 4px", textAlign: "right", whiteSpace: "nowrap" }}>
                {canManage(a) && <AscentActions a={a} onEdit={onEdit} onDelete={onDelete} />}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
