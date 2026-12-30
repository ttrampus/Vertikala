import { useState, useCallback, useEffect, useRef } from "react";
import { useParams, useNavigate } from "react-router-dom";
import FeaturedImagePicker from "@/components/FeaturedImagePicker";
import { supabase } from "@/lib/supabaseClient";
import { uploadToSupabase } from "@/lib/uploadToSupabase";
import { useAuth } from "@/lib/AuthContext";
import { useAdminGuard } from "@/lib/useAdminGuard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import ImageUploader from "../components/ImageUploader";
import ClimbMetaForm from "../components/ClimbMetaForm";
import ImageResizeOverlay from "@/components/ImageResizeOverlay";

import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Loader2, ArrowLeft, X, Save, Send,
  Bold, Italic, Underline as UnderlineIcon, List, ListOrdered,
  Quote, Link as LinkIcon, Image as ImageIcon, Video,
  AlignLeft, AlignCenter, AlignRight, Heading2, Heading3,
  Minus, Undo, Redo, Columns2,
} from "lucide-react";

import { useEditor, EditorContent, Node } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import TextAlign from "@tiptap/extension-text-align";
import { FigureNode } from "@/lib/FigureNode";
import { RawHtmlNode } from "@/lib/RawHtmlNode";
import { ImageRow } from "@/lib/ImageRowNode";
import SideBySideModal from "@/components/SideBySideModal";
import Placeholder from "@tiptap/extension-placeholder";
import Link from "@tiptap/extension-link";
import Underline from "@tiptap/extension-underline";
import { useBackdropClose } from "@/lib/useBackdropClose";
import Arrow from "@/components/Arrow";
import DateField from "@/components/DateField";

const categories = ["climbs", "trips", "events", "training", "news"];
const categoryLabels = { climbs: "Vzponi", trips: "Izleti", events: "Tabori in dogodki", training: "Trening", news: "Novice" };
const VIDEO_MAX_BYTES = 50 * 1024 * 1024;

function extractYoutubeId(url) {
  const patterns = [
    /youtube\.com\/watch\?v=([^&]+)/,
    /youtu\.be\/([^?]+)/,
    /youtube\.com\/embed\/([^?]+)/,
    /youtube\.com\/shorts\/([^?]+)/,
  ];
  for (const p of patterns) {
    const m = url.match(p);
    if (m) return m[1];
  }
  return null;
}

// ── VideoNode: thumbnail preview in editor, real iframe in published HTML ─────
const VideoNode = Node.create({
  name: "videoNode",
  group: "block",
  atom: true,
  draggable: true,

  addAttributes() {
    return {
      src: { default: null },
      type: { default: "upload" },
      youtubeId: { default: null },
    };
  },

  parseHTML() {
  return [
    {
      tag: 'div[data-type="video-node"]',
      getAttrs: (dom) => {
        const videoType = dom.getAttribute("data-video-type");
        const youtubeId = dom.getAttribute("data-youtube-id");
        const video = dom.querySelector("video");
        const src = video ? video.getAttribute("src") : null;
        return {
          type: videoType || "upload",
          youtubeId: youtubeId || null,
          src: src || null,
        };
      },
    },
  ];
},

  renderHTML({ node }) {
    const { src, type, youtubeId } = node.attrs;
    if (type === "youtube" && youtubeId) {
      return ["div", { "data-type": "video-node", "data-video-type": "youtube", "data-youtube-id": youtubeId, style: "margin:12px 0;" },
        ["iframe", {
          src: `https://www.youtube-nocookie.com/embed/${youtubeId}`,
          width: "100%", height: "400", frameborder: "0",
          allow: "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture",
          allowfullscreen: "true",
          style: "border-radius:10px;display:block;width:100%;",
        }],
      ];
    }
    return ["div", { "data-type": "video-node", "data-video-type": "upload", style: "margin:12px 0;" },
      ["video", {
        src, controls: "true", style: "width:100%;border-radius:10px;display:block;max-height:480px;background:#000;",
      }],
    ];
  },

  addNodeView() {
    return ({ node }) => {
      const { src, type, youtubeId } = node.attrs;
      const wrapper = document.createElement("div");
      wrapper.setAttribute("data-type", "video-node");
      wrapper.style.cssText = "margin:12px 0;border-radius:10px;overflow:hidden;background:#000;position:relative;cursor:pointer;";

      if (type === "youtube" && youtubeId) {
        wrapper.style.aspectRatio = "16/9";
        const thumb = document.createElement("img");
        thumb.src = `https://img.youtube.com/vi/${youtubeId}/hqdefault.jpg`;
        thumb.style.cssText = "width:100%;height:100%;object-fit:cover;display:block;";
        wrapper.appendChild(thumb);
        const play = document.createElement("div");
        play.style.cssText = "position:absolute;inset:0;display:flex;align-items:center;justify-content:center;";
        play.innerHTML = `<div style="width:64px;height:64px;background:rgba(255,0,0,0.9);border-radius:50%;display:flex;align-items:center;justify-content:center;">
          <svg width="26" height="26" viewBox="0 0 24 24" fill="white"><polygon points="5,3 19,12 5,21"/></svg>
        </div>`;
        wrapper.appendChild(play);
        const label = document.createElement("div");
        label.style.cssText = "position:absolute;bottom:8px;left:10px;color:rgba(255,255,255,0.8);font-size:11px;font-family:sans-serif;";
        label.textContent = "YouTube · kliknite za odpiranje v novem zavihku";
        wrapper.appendChild(label);
        wrapper.addEventListener("click", () => {
          window.open(`https://www.youtube.com/watch?v=${youtubeId}`, "_blank");
        });
      } else {
        const video = document.createElement("video");
        video.src = src;
        video.controls = true;
        video.style.cssText = "width:100%;display:block;max-height:480px;background:#000;";
        wrapper.appendChild(video);
      }

      return { dom: wrapper };
    };
  },
});

function insertVideoNode(editor, { src, type, youtubeId }) {
  editor.chain().focus().insertContent({ type: "videoNode", attrs: { src, type, youtubeId } }).run();
}

function ToolBtn({ onClick, active, disabled, title, children }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} title={title}
      className={`p-1.5 rounded-md transition-colors ${active ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground hover:bg-muted"} disabled:opacity-30 disabled:cursor-not-allowed`}>
      {children}
    </button>
  );
}

function Sep() {
  return <div className="w-px h-5 bg-border mx-1 self-center" />;
}

function VideoModal({ editor, onClose }) {
  const [tab, setTab] = useState("url");
  const [url, setUrl] = useState("");
  const [uploading, setUploading] = useState(false);

  const handleUrl = () => {
    const trimmed = url.trim();
    if (!trimmed) return;
    const ytId = extractYoutubeId(trimmed);
    if (ytId) {
      insertVideoNode(editor, { src: null, type: "youtube", youtubeId: ytId });
    } else {
      insertVideoNode(editor, { src: trimmed, type: "upload", youtubeId: null });
    }
    onClose();
  };

  const handleFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("video/")) { alert("Izberite video datoteko."); return; }
    if (file.size > VIDEO_MAX_BYTES) { alert("Video mora biti manjši od 50 MB."); return; }
    setUploading(true);
    try {
      const publicUrl = await uploadToSupabase(file, "videos");
      insertVideoNode(editor, { src: publicUrl, type: "upload", youtubeId: null });
      onClose();
    } catch (err) {
      alert(`Nalaganje ni uspelo: ${err.message}`);
    } finally {
      setUploading(false);
    }
  };

  const backdrop = useBackdropClose(onClose);
  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center"
      {...backdrop}>
      <div className="bg-background rounded-2xl p-6 w-full max-w-md shadow-2xl border border-border">
        <h3 className="font-semibold text-base mb-4">Vstavi video</h3>
        <div className="flex gap-1 mb-5 p-1 bg-muted rounded-lg">
          <button onClick={() => setTab("url")}
            className={`flex-1 text-sm py-1.5 rounded-md transition-colors font-medium ${tab === "url" ? "bg-background shadow-sm text-foreground" : "text-muted-foreground hover:text-foreground"}`}>
            YouTube / URL
          </button>
          <button onClick={() => setTab("upload")}
            className={`flex-1 text-sm py-1.5 rounded-md transition-colors font-medium ${tab === "upload" ? "bg-background shadow-sm text-foreground" : "text-muted-foreground hover:text-foreground"}`}>
            Naloži z naprave
          </button>
        </div>
        {tab === "url" ? (
          <>
            <p className="text-xs text-muted-foreground mb-3">Prilepite YouTube URL — v urejevalniku se prikaže kot sličica, ob objavi pa se predvaja.</p>
            <Input value={url} onChange={(e) => setUrl(e.target.value)}
              placeholder="https://youtube.com/watch?v=..." onKeyDown={(e) => e.key === "Enter" && handleUrl()} autoFocus />
            <div className="flex gap-2 justify-end mt-4">
              <Button variant="outline" size="sm" onClick={onClose}>Prekliči</Button>
              <Button size="sm" onClick={handleUrl} disabled={!url.trim()}>Vstavi</Button>
            </div>
          </>
        ) : (
          <>
            <p className="text-xs text-muted-foreground mb-3">Izberite video z naprave. Največ 50 MB — priporočeno MP4.</p>
            <label className={`flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-border hover:border-primary/50 py-8 cursor-pointer transition-colors ${uploading ? "opacity-50 pointer-events-none" : ""}`}>
              {uploading
                ? <><Loader2 className="h-7 w-7 text-muted-foreground animate-spin" /><span className="text-sm text-muted-foreground">Nalagam…</span></>
                : <><Video className="h-7 w-7 text-muted-foreground" /><span className="text-sm text-muted-foreground">Kliknite za izbiro videa</span><span className="text-xs text-muted-foreground/60">MP4, MOV, WebM · največ 50 MB</span></>}
              <input type="file" accept="video/*" className="hidden" onChange={handleFile} disabled={uploading} />
            </label>
            <div className="flex gap-2 justify-end mt-4">
              <Button variant="outline" size="sm" onClick={onClose}>Prekliči</Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function LinkModal({ onInsert, onClose }) {
  const [url, setUrl] = useState("");
  const handle = () => { if (url.trim()) { onInsert(url.trim()); onClose(); } };
  const backdrop = useBackdropClose(onClose);
  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center"
      {...backdrop}>
      <div className="bg-background rounded-2xl p-6 w-full max-w-md shadow-2xl border border-border">
        <h3 className="font-semibold text-base mb-1">Vstavi povezavo</h3>
        <Input value={url} onChange={(e) => setUrl(e.target.value)}
          placeholder="https://..." onKeyDown={(e) => e.key === "Enter" && handle()} autoFocus />
        <div className="flex gap-2 justify-end mt-4">
          <Button variant="outline" size="sm" onClick={onClose}>Prekliči</Button>
          <Button size="sm" onClick={handle} disabled={!url.trim()}>Vstavi</Button>
        </div>
      </div>
    </div>
  );
}

export default function EditPost() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user, isAdmin, profile, isLoadingAuth } = useAuth();
  const adminGuard = useAdminGuard();
  // Pin-to-top is an admin OR owner action. The server (blogpost_guard_pin
  // trigger) enforces the same rule, so this only governs whether the control
  // is shown — it is not the security boundary.
  const canPin = isAdmin || profile?.is_owner === true;
  const editorContainerRef = useRef(null);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [featuredUploading, setFeaturedUploading] = useState(false);
  const [imageUploading, setImageUploading] = useState(false);
  const [showVideo, setShowVideo] = useState(false);
  const [showLink, setShowLink] = useState(false);
  const [showSideBySide, setShowSideBySide] = useState(false);
  const [initialContent, setInitialContent] = useState(null);
  const origPinnedAt = useRef(null);

  // pinned_until is held in the form as a <input type="datetime-local"> string
  // ("YYYY-MM-DDTHH:mm", local time); "" means a permanent pin. These convert
  // to/from the ISO timestamp the database stores.
  const toLocalInput = (iso) => {
    if (!iso) return "";
    const d = new Date(iso);
    if (isNaN(d)) return "";
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
  };
  const inHours = (h) => toLocalInput(new Date(Date.now() + h * 3600 * 1000).toISOString());
  // Slovene readout of the chosen end time ("18. 11. 2026 ob 14:00"). The native
  // datetime-local picker renders in the browser's own locale, so this is the
  // authoritative, always-Slovene label we show the user.
  const fmtSl = (localInput) => {
    if (!localInput) return "";
    const d = new Date(localInput);
    if (isNaN(d)) return "";
    const date = d.toLocaleDateString("sl-SI", { day: "numeric", month: "numeric", year: "numeric" });
    const time = d.toLocaleTimeString("sl-SI", { hour: "2-digit", minute: "2-digit" });
    return `${date} ob ${time}`;
  };

  const [form, setForm] = useState({
    title: "", summary: "", content: "", featured_image: "", focal_point: null, images: [], tags: [], category: "climbs", status: "published", climb_metadata: {}, is_public: true, pinned: false, pinned_until: "", pin_badge: true,
  });
  const [tagInput, setTagInput] = useState("");

  const editor = useEditor({
    extensions: [
      StarterKit.configure({ link: false, underline: false }),
      Underline,
      FigureNode,
      RawHtmlNode,
      VideoNode,
      ImageRow,
      TextAlign.configure({ types: ["heading", "paragraph", "figure"] }),
      Placeholder.configure({ placeholder: "Write your story…" }),
      Link.configure({ openOnClick: false }),
    ],
    onUpdate: ({ editor }) => {
      setForm((prev) => ({ ...prev, content: editor.getHTML() }));
    },
    editorProps: {
      attributes: {
        class: "prose prose-slate max-w-none min-h-[320px] px-5 py-4 focus:outline-none font-serif text-base leading-relaxed",
      },
    },
  });

  useEffect(() => {
    if (editor && initialContent !== null) {
      editor.commands.setContent(initialContent);
      setInitialContent(null);
    }
  }, [editor, initialContent]);

  useEffect(() => {
    if (isLoadingAuth) return;
    if (!user) { navigate("/login"); return; }
    loadPost();
  }, [id, user, isLoadingAuth]);

  const loadPost = async () => {
    setLoading(true);
    // Explicit column list — see the same note in PostDetail.jsx's loadPost:
    // author_email is revoked from anon/authenticated, and select("*") errors
    // against a table that only has column-level grants.
    const { data, error } = await supabase
      .from("BlogPost")
      .select("id, title, summary, content, featured_image, focal_point, images, tags, category, climb_metadata, status, author_name, created_by, created_by_id, created_date, updated_date, deleted_at, is_public, is_sample, likes_count, comments_count, views_count, wp_id, pinned_at, pinned_until, pinned_badge")
      .eq("id", id)
      .single();
    if (error) { console.error(error); navigate("/dashboard"); return; }
    if (data.created_by_id !== user.id && !isAdmin) { alert("Te objave ne morete urejati."); navigate("/dashboard"); return; }
    // Someone else's post: ask for the 2FA code now, not after they have edited.
    if (data.created_by_id !== user.id && !adminGuard()) return;
    // Remember the original pin timestamp so re-saving an already-pinned post
    // keeps its place (we don't bump pinned_at just because the post was edited).
    origPinnedAt.current = data.pinned_at || null;
    setForm({
      title: data.title || "",
      summary: data.summary || "",
      content: data.content || "",
      featured_image: data.featured_image || "",
      focal_point: data.focal_point || null,
      images: data.images || [],
      tags: data.tags || [],
      category: data.category || "climbs",
      status: data.status || "published",
      climb_metadata: data.climb_metadata || {},
      is_public: data.is_public !== false,
      pinned: data.pinned_at != null,
      pinned_until: toLocalInput(data.pinned_until),
      pin_badge: data.pinned_badge !== false,
    });
    setInitialContent(data.content || "");
    setLoading(false);
  };

  const handleInlineImage = useCallback(async (e) => {
    const file = e.target.files?.[0];
    if (!file || !editor) return;
    setImageUploading(true);
    try {
      const url = await uploadToSupabase(file, "inline");
      editor.chain().focus().insertContent({ type: "figure", attrs: { src: url, alt: "" } }).run();
    } catch (err) {
      alert(`Nalaganje ni uspelo: ${err.message}`);
    } finally {
      setImageUploading(false);
      e.target.value = "";
    }
  }, [editor]);

  const handleFeaturedUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFeaturedUploading(true);
    try {
      const url = await uploadToSupabase(file, "inline");
      // Žarišče velja za točno tisto sliko, ki je bila takrat izbrana —
      // ob novi sliki se vrne na sredino.
      setForm((prev) => ({ ...prev, featured_image: url, focal_point: null }));
    } catch (err) {
      alert(`Nalaganje ni uspelo: ${err.message}`);
    } finally {
      setFeaturedUploading(false);
    }
  };

  const updateForm = (field, value) => setForm((prev) => ({ ...prev, [field]: value }));
  const addTag = () => {
    const tag = tagInput.trim().toLowerCase();
    if (tag && !form.tags.includes(tag)) updateForm("tags", [...form.tags, tag]);
    setTagInput("");
  };
  const removeTag = (tag) => updateForm("tags", form.tags.filter((t) => t !== tag));

  const handleSubmit = async (status) => {
    if (!form.title.trim() || !form.content.trim()) return;
    setSaving(true);
    try {
      const climbMeta = form.category === "climbs" && Object.keys(form.climb_metadata || {}).length > 0
        ? form.climb_metadata : null;
      // .select() matters: when RLS rejects the row, PostgREST does NOT
      // return an error — it just updates nothing. Without asking for the
      // updated row back, a blocked save looked exactly like a successful one
      // and we navigated away having saved nothing.
      const payload = { title: form.title, summary: form.summary, content: form.content, featured_image: form.featured_image, focal_point: form.focal_point, images: form.images, tags: form.tags, category: form.category, climb_metadata: climbMeta, is_public: form.is_public, status };
      // Only an admin/owner writes the pin columns; normal authors never send
      // them, so they can edit a pinned post without touching (or needing rights
      // to) its pin, and the guard trigger is never tripped on an ordinary save.
      if (canPin) {
        payload.pinned_at = form.pinned ? (origPinnedAt.current || new Date().toISOString()) : null;
        payload.pinned_until = form.pinned && form.pinned_until ? new Date(form.pinned_until).toISOString() : null;
        payload.pinned_badge = form.pinned ? form.pin_badge !== false : true;
      }
      const { data, error } = await supabase.from("BlogPost")
        .update(payload)
        .eq("id", id)
        .select("id");
      if (error) throw error;
      if (!data?.length) throw new Error("Baza je zavrnila spremembo (nimate pravic za urejanje te objave).");
      // replace: the finished form shouldn't stay in history — back from the
      // post should return to where the author started, not the stale form.
      navigate(`/post/${id}`, { replace: true });
    } catch (err) {
      console.error(err);
      alert("Shranjevanje objave ni uspelo: " + (err?.message || "neznana napaka"));
    } finally {
      setSaving(false);
    }
  };

  if (isLoadingAuth || loading) return <div className="fixed inset-0 flex items-center justify-center"><Loader2 className="h-8 w-8 animate-spin text-muted-foreground" /></div>;

  return (
    <div className="min-h-screen max-w-4xl mx-auto px-6 py-8 lg:py-16 pt-24 lg:pt-24">
      {showVideo && editor && <VideoModal editor={editor} onClose={() => setShowVideo(false)} />}
      {showLink && <LinkModal onInsert={(url) => editor?.chain().focus().setLink({ href: url }).run()} onClose={() => setShowLink(false)} />}
      {showSideBySide && editor && <SideBySideModal editor={editor} onClose={() => setShowSideBySide(false)} />}

      <button onClick={() => navigate(-1)} className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground mb-8">
        <ArrowLeft className="h-4 w-4" /> Nazaj
      </button>

      <h1 className="font-sans font-extrabold text-3xl tracking-tighter mb-8">Uredi objavo</h1>

      <div className="space-y-8">
        <div>
          <label className="block text-sm font-sans font-medium mb-2">Naslovna slika</label>
          <FeaturedImagePicker
            value={form.featured_image}
            focus={form.focal_point}
            onFocusChange={(v) => updateForm("focal_point", v)}
            onRemove={() => setForm((prev) => ({ ...prev, featured_image: "", focal_point: null }))}
            onUpload={handleFeaturedUpload}
            uploading={featuredUploading}
          />
        </div>

        <div>
          <label className="block text-sm font-sans font-medium mb-2">Naslov</label>
          <Input value={form.title} onChange={(e) => updateForm("title", e.target.value)}
            placeholder="Naslov vaše objave…" className="text-xl font-sans font-bold h-14 border-border" />
        </div>

        <div>
          <label className="block text-sm font-sans font-medium mb-2">Povzetek</label>
          <Textarea value={form.summary} onChange={(e) => updateForm("summary", e.target.value)}
            placeholder="Kratek opis vaše objave…" className="font-serif resize-none" rows={3} />
        </div>

        <div>
          <label className="block text-sm font-sans font-medium mb-2">Kategorija</label>
          <Select value={form.category} onValueChange={(v) => updateForm("category", v)}>
            <SelectTrigger className="w-48"><SelectValue /></SelectTrigger>
            <SelectContent>
              {categories.map((cat) => <SelectItem key={cat} value={cat}>{categoryLabels[cat] || cat}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>

        <div>
          <label className="block text-sm font-sans font-medium mb-2">Vidnost</label>
          <label className="flex items-center gap-2.5 cursor-pointer w-fit">
            <Switch checked={form.is_public} onCheckedChange={(v) => updateForm("is_public", v)} />
            <span className="text-sm text-muted-foreground font-sans">{form.is_public ? "Javno vidno vsem obiskovalcem" : "Vidno samo prijavljenim članom"}</span>
          </label>
        </div>

        {canPin && (
          <div>
            <label className="block text-sm font-sans font-medium mb-2">Pripni na vrh</label>
            <label className="flex items-center gap-2.5 cursor-pointer w-fit">
              <Switch checked={!!form.pinned} onCheckedChange={(v) => updateForm("pinned", v)} />
              <span className="text-sm text-muted-foreground font-sans">{form.pinned ? "Prikazano na vrhu domače strani (z oznako »Aktualno«)" : "Običajen vrstni red (po datumu)"}</span>
            </label>
            {form.pinned && (
              <div className="mt-3 pl-1">
                <label className="flex items-center gap-2.5 cursor-pointer w-fit mb-3">
                  <Switch checked={form.pin_badge !== false} onCheckedChange={(v) => updateForm("pin_badge", v)} />
                  <span className="text-sm text-muted-foreground font-sans">{form.pin_badge !== false ? "Prikaži oznako »Aktualno«" : "Brez oznake (objava je še vedno na vrhu)"}</span>
                </label>
                <div className="text-xs font-sans font-medium text-muted-foreground mb-2">Trajanje</div>
                <div className="flex flex-wrap gap-2 mb-2">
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
                        onClick={() => updateForm("pinned_until", opt.val)}
                        className={`px-3 py-1.5 rounded-md text-xs font-sans font-medium border transition-colors ${active ? "bg-primary text-primary-foreground border-primary" : "bg-muted/40 text-muted-foreground border-border hover:border-primary/50"}`}
                      >{opt.label}</button>
                    );
                  })}
                </div>
                <div className="flex items-center gap-2 text-xs font-sans text-muted-foreground">
                  <span className="whitespace-nowrap">Do (po meri):</span>
                  <DateField
                    value={(form.pinned_until || "").slice(0, 10)}
                    onChange={(iso) => updateForm("pinned_until", iso ? `${iso}T23:59` : "")}
                    className="bg-input border border-border rounded-md px-2 py-1 text-foreground text-xs w-40"
                  />
                </div>
                <p className="text-xs font-sans text-muted-foreground/70 mt-1.5">
                  {form.pinned_until
                    ? `Pripeto do ${fmtSl(form.pinned_until)} — nato se objava samodejno vrne med ostale po datumu.`
                    : "Objava ostane pripeta, dokler je ročno ne odpnete."}
                </p>
              </div>
            )}
          </div>
        )}

        <div>
          <label className="block text-sm font-sans font-medium mb-2">Oznake</label>
          <div className="flex flex-wrap gap-2 mb-2">
            {form.tags.map((tag) => (
              <span key={tag} className="flex items-center gap-1 px-3 py-1 rounded-full bg-muted text-sm font-sans">
                #{tag}
                <button onClick={() => removeTag(tag)} className="ml-1 hover:text-destructive"><X className="h-3 w-3" /></button>
              </span>
            ))}
          </div>
          <div className="flex gap-2">
            <Input value={tagInput} onChange={(e) => setTagInput(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), addTag())}
              placeholder="Dodaj oznako…" className="max-w-xs" />
            <Button variant="outline" onClick={addTag} size="sm">Dodaj</Button>
          </div>
        </div>

        {/* Climb metadata — only shown for climbs category */}
        {form.category === "climbs" && (
          <ClimbMetaForm
            value={form.climb_metadata}
            onChange={(meta) => updateForm("climb_metadata", meta)}
          />
        )}

        <div>
          <label className="block text-sm font-sans font-medium mb-2">Vsebina</label>
          <div ref={editorContainerRef} className="rounded-xl border border-border bg-background shadow-sm"
            style={{ position: "relative", overflow: "visible" }}>
            <div className="flex flex-wrap items-center gap-0.5 px-3 py-2 border-b border-border bg-muted/30 rounded-t-xl">
              <ToolBtn onClick={() => editor?.chain().focus().undo().run()} disabled={!editor?.can().undo()} title="Razveljavi"><Undo size={15} /></ToolBtn>
              <ToolBtn onClick={() => editor?.chain().focus().redo().run()} disabled={!editor?.can().redo()} title="Ponovi"><Redo size={15} /></ToolBtn>
              <Sep />
              <ToolBtn onClick={() => editor?.chain().focus().toggleHeading({ level: 2 }).run()} active={editor?.isActive("heading", { level: 2 })} title="Naslov 2"><Heading2 size={15} /></ToolBtn>
              <ToolBtn onClick={() => editor?.chain().focus().toggleHeading({ level: 3 }).run()} active={editor?.isActive("heading", { level: 3 })} title="Naslov 3"><Heading3 size={15} /></ToolBtn>
              <Sep />
              <ToolBtn onClick={() => editor?.chain().focus().toggleBold().run()} active={editor?.isActive("bold")} title="Krepko"><Bold size={15} /></ToolBtn>
              <ToolBtn onClick={() => editor?.chain().focus().toggleItalic().run()} active={editor?.isActive("italic")} title="Ležeče"><Italic size={15} /></ToolBtn>
              <ToolBtn onClick={() => editor?.chain().focus().toggleUnderline().run()} active={editor?.isActive("underline")} title="Podčrtano"><UnderlineIcon size={15} /></ToolBtn>
              <Sep />
              <ToolBtn onClick={() => editor?.chain().focus().setTextAlign("left").run()} active={editor?.isActive({ textAlign: "left" })} title="Poravnaj levo"><AlignLeft size={15} /></ToolBtn>
              <ToolBtn onClick={() => editor?.chain().focus().setTextAlign("center").run()} active={editor?.isActive({ textAlign: "center" })} title="Poravnaj na sredino"><AlignCenter size={15} /></ToolBtn>
              <ToolBtn onClick={() => editor?.chain().focus().setTextAlign("right").run()} active={editor?.isActive({ textAlign: "right" })} title="Poravnaj desno"><AlignRight size={15} /></ToolBtn>
              <Sep />
              <ToolBtn onClick={() => editor?.chain().focus().toggleBulletList().run()} active={editor?.isActive("bulletList")} title="Seznam s pikami"><List size={15} /></ToolBtn>
              <ToolBtn onClick={() => editor?.chain().focus().toggleOrderedList().run()} active={editor?.isActive("orderedList")} title="Oštevilčen seznam"><ListOrdered size={15} /></ToolBtn>
              <ToolBtn onClick={() => editor?.chain().focus().toggleBlockquote().run()} active={editor?.isActive("blockquote")} title="Citat"><Quote size={15} /></ToolBtn>
              <ToolBtn onClick={() => editor?.chain().focus().setHorizontalRule().run()} title="Ločilo"><Minus size={15} /></ToolBtn>
              <Sep />
              <ToolBtn onClick={() => setShowLink(true)} active={editor?.isActive("link")} title="Vstavi povezavo"><LinkIcon size={15} /></ToolBtn>
              <Sep />
              <label title="Vstavi sliko"
                className={`p-1.5 rounded-md transition-colors cursor-pointer ${imageUploading ? "opacity-40 pointer-events-none" : "text-muted-foreground hover:text-foreground hover:bg-muted"}`}>
                {imageUploading ? <Loader2 size={15} className="animate-spin" /> : <ImageIcon size={15} />}
                <input type="file" accept="image/*" className="hidden" onChange={handleInlineImage} disabled={imageUploading} />
              </label>
              <ToolBtn onClick={() => setShowSideBySide(true)} title="Slike drug ob drugem"><Columns2 size={15} /></ToolBtn>
              <ToolBtn onClick={() => setShowVideo(true)} title="Vstavi video ali naloži z naprave"><Video size={15} /></ToolBtn>
            </div>
            <ImageResizeOverlay editorContainerRef={editorContainerRef} editor={editor} />
            <EditorContent editor={editor} />
          </div>

          <div className="mt-2.5 rounded-lg bg-muted/40 border border-border px-4 py-2.5 grid grid-cols-2 gap-x-6 gap-y-1">
            <p className="col-span-2 text-xs font-semibold text-foreground/60 mb-0.5">Namigi</p>
            <p className="text-xs text-muted-foreground"><ImageIcon className="inline h-3 w-3 mr-1" />Kliknite sliko: vogali spremenijo velikost, povlecite jo za premik, Delete jo izbriše</p>
            <p className="text-xs text-muted-foreground"><ImageIcon className="inline h-3 w-3 mr-1" />Orodna vrstica nad izbrano sliko <Arrow /> poravnava ali besedilo ob sliki</p>
            <p className="text-xs text-muted-foreground"><Columns2 className="inline h-3 w-3 mr-1" />Ikona stolpcev <Arrow /> 2–4 slike drug ob drugem</p>
            <p className="text-xs text-muted-foreground"><Video className="inline h-3 w-3 mr-1" />Ikona videa <Arrow /> YouTube povezava ali nalaganje z naprave</p>
            <p className="text-xs text-muted-foreground"><ImageIcon className="inline h-3 w-3 mr-1" />Ikona slike <Arrow /> naložite fotografijo na mesto kazalca</p>
          </div>
        </div>

        <div>
          <label className="block text-sm font-sans font-medium mb-2">Galerija fotografij</label>
          <ImageUploader images={form.images} onChange={(imgs) => updateForm("images", imgs)} />
        </div>

        <div className="flex flex-wrap gap-3 pt-4 border-t border-border">
          <Button onClick={() => handleSubmit("draft")} variant="outline"
            disabled={saving || !form.title.trim()} className="gap-2">
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            Shrani osnutek
          </Button>
          <Button onClick={() => handleSubmit("published")}
            disabled={saving || !form.title.trim() || !form.content.trim()} className="gap-2">
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            Objavi
          </Button>
        </div>
      </div>

      <style>{`
        .tiptap p.is-editor-empty:first-child::before {
          content: attr(data-placeholder);
          float: left;
          color: hsl(var(--muted-foreground));
          pointer-events: none;
          height: 0;
        }
        .tiptap img {
          max-width: 100%;
          height: auto;
          border-radius: 8px;
          cursor: pointer;
          display: block;
          margin: 8px 0;
        }
        /* Wrapped figures: the float comes from the node's inline style; the
           editor only has to keep blocks from sliding up beside it. */
        .tiptap h2, .tiptap h3 { clear: both; }
        .tiptap::after { content: ""; display: block; clear: both; }
        .tiptap figure[data-wrap] img { margin: 0; }
        .tiptap [data-type="image-row"] {
          display: flex !important;
          flex-direction: row !important;
          width: 100% !important;
          margin: 12px 0 !important;
          overflow: hidden;
        }
        .tiptap [data-type="image-row"] > div {
          flex: 1 !important;
          min-width: 0 !important;
          box-sizing: border-box !important;
        }
        .tiptap [data-type="image-row"] img {
          width: 100% !important;
          max-width: 100% !important;
          height: auto !important;
          display: block !important;
          margin: 0 !important;
          border-radius: 6px;
        }
        .tiptap [data-type="video-node"] { border-radius: 10px; overflow: hidden; margin: 12px 0; display: block; }
        /* Text (paragraphs, headings, lists, quotes, links) is styled by the
           shared .prose rules in index.css — the same ones the post page uses. */
        .tiptap figcaption {
          display: block; width: 100%; box-sizing: border-box;
          text-align: center; font-style: italic; font-size: 13px;
          color: inherit; opacity: 0.80; outline: none; min-height: 1.4em;
          border-bottom: 1px dashed rgba(120,120,120,0.45);
          padding: 5px 4px; margin-top: 6px;
          transition: opacity 0.15s, border-color 0.15s;
        }
        .tiptap figcaption:focus {
          opacity: 1;
          border-bottom-color: rgba(232,80,26,0.55);
        }
        .tiptap figcaption:empty::before {
          content: attr(data-placeholder);
          opacity: 0.45; pointer-events: none;
        }
      `}</style>
    </div>
  );
}