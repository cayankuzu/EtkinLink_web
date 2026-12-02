// The public preview of an event shared from the app (e/?id=<uuid>). It reads
// one event through the `get_public_event_preview` RPC with the site's
// publishable key: catalog fields only, never user data. Everything shown is
// set with textContent; nothing from the API becomes markup.
import "../main.css";

type EventPreview = {
  title: string;
  start_at: string;
  end_at: string | null;
  venue: string | null;
  district: string | null;
  city: string | null;
  image_url: string | null;
  categories: string[] | null;
  attendee_count: number | string | null;
  source_url: string | null;
};

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Same rule as the app and the RPC: an etkinlik.io event page and nothing else.
const etkinlikEventPathPattern =
  /^\/etkinlik\/[1-9]\d{0,14}(?:\/[a-z0-9](?:[a-z0-9-]{0,198}[a-z0-9])?)?\/?$/i;
const requestTimeoutMs = 10_000;

const element = <T extends HTMLElement>(selector: string): T | null =>
  document.querySelector<T>(selector);

function setText(selector: string, value: string): void {
  const target = element(selector);
  if (target) target.textContent = value;
}

function show(selector: string, visible: boolean): void {
  const target = element(selector);
  if (target) target.hidden = !visible;
}

function showMessage(title: string, message: string): void {
  setText("[data-event-title]", title);
  setText("[data-event-status]", message);
  document.title = `${title} · EtkinLink`;
}

function safeHttpsUrl(value: string | null): URL | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password
      ? url
      : null;
  } catch {
    return null;
  }
}

function etkinlikPage(value: string | null): string | null {
  const url = safeHttpsUrl(value);
  if (
    !url ||
    url.origin !== "https://etkinlik.io" ||
    url.search ||
    url.hash ||
    !etkinlikEventPathPattern.test(url.pathname)
  ) {
    return null;
  }
  return url.href;
}

const dateFormat = new Intl.DateTimeFormat("tr-TR", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Istanbul",
});
const timeFormat = new Intl.DateTimeFormat("tr-TR", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Istanbul",
});

function formatWhen(startAt: string, endAt: string | null): string {
  const start = new Date(startAt);
  if (Number.isNaN(start.getTime())) return "Tarih bilgisi yok";
  const end = endAt ? new Date(endAt) : null;
  const startText = dateFormat.format(start);
  if (!end || Number.isNaN(end.getTime())) return startText;
  return `${startText} – ${timeFormat.format(end)}`;
}

function render(event: EventPreview): void {
  const title = event.title.trim() || "Etkinlik";
  setText("[data-event-title]", title);
  document.title = `${title} · EtkinLink`;
  setText(
    "[data-event-status]",
    "Etkinlik bilgisi Etkinlik.io kaynağından alınır.",
  );

  const category = event.categories?.find((name) => name.trim()) ?? "";
  setText("[data-event-category]", category);
  show("[data-event-category]", Boolean(category));

  setText("[data-event-date]", formatWhen(event.start_at, event.end_at));
  const place = [event.venue, event.district, event.city]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(" · ");
  setText("[data-event-place]", place);
  show("[data-event-place-row]", Boolean(place));

  const attendees = Number(event.attendee_count ?? 0);
  if (Number.isFinite(attendees) && attendees > 0) {
    setText("[data-event-attendees]", `${attendees} kişi katılıyor`);
    show("[data-event-attendees-row]", true);
  }
  show("[data-event-facts]", true);

  const poster = element<HTMLImageElement>("[data-event-poster]");
  const posterUrl = safeHttpsUrl(event.image_url);
  if (poster && posterUrl) {
    poster.addEventListener("error", () => {
      poster.hidden = true;
    });
    poster.src = posterUrl.href;
    poster.hidden = false;
  }

  const source = element<HTMLAnchorElement>("[data-event-source]");
  const sourceUrl = etkinlikPage(event.source_url);
  if (source && sourceUrl) {
    source.href = sourceUrl;
    show("[data-event-source-row]", true);
  }
}

async function load(): Promise<void> {
  const id = new URLSearchParams(window.location.search).get("id")?.trim();
  if (!id || !uuidPattern.test(id)) {
    showMessage(
      "Etkinlik bulunamadı",
      "Bağlantı eksik ya da hatalı görünüyor. Paylaşılan bağlantıyı yeniden açmayı dene.",
    );
    return;
  }

  const baseUrl = safeHttpsUrl(import.meta.env.VITE_SUPABASE_URL?.trim() ?? "");
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim();
  if (!baseUrl || !key) {
    showMessage(
      "Etkinlik şu anda gösterilemiyor",
      "Sayfa yapılandırması eksik. Lütfen daha sonra yeniden dene.",
    );
    return;
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), requestTimeoutMs);
  try {
    const response = await fetch(
      new URL("/rest/v1/rpc/get_public_event_preview", baseUrl),
      {
        method: "POST",
        headers: {
          apikey: key,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({ p_event_id: id.toLowerCase() }),
        signal: controller.signal,
        credentials: "omit",
        referrerPolicy: "no-referrer",
      },
    );
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const rows = (await response.json()) as unknown;
    const event = Array.isArray(rows)
      ? (rows[0] as EventPreview | undefined)
      : undefined;
    if (!event || typeof event.title !== "string") {
      showMessage(
        "Etkinlik bulunamadı",
        "Etkinlik iptal edilmiş, sona ereli uzun zaman olmuş ya da bağlantı eski olabilir.",
      );
      return;
    }
    render(event);
  } catch {
    showMessage(
      "Etkinlik şu anda yüklenemedi",
      "Bağlantını kontrol edip sayfayı yeniden yüklemeyi dene.",
    );
  } finally {
    window.clearTimeout(timer);
  }
}

void load();
