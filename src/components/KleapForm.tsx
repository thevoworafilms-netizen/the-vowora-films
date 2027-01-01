import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type RefObject,
} from "react";

/**
 * KleapForm — built-in form collection for Astro apps (React island).
 *
 * Submissions go straight to the user's Kleap dashboard with ZERO setup, exactly
 * like the Next.js KleapForm: it POSTs multipart/form-data to https://form.kleap.co
 * with { app_id, form_id, form_name, ...fields }. The endpoint is public + CORS-open
 * and resolves the app from PUBLIC_APP_ID when inlined, otherwise from the request
 * Origin hostname ({slug}.kleap.io or a custom domain) — so a static site on
 * Cloudflare Workers collects submissions without any server code.
 *
 * Self-contained on purpose: plain inputs + Tailwind, no shadcn/react-hook-form/zod
 * imports, so it always builds regardless of which ui primitives an app has.
 *
 * Usage (hydrate with a client directive — it's interactive):
 *   import KleapForm from "@/components/KleapForm";
 *   <KleapForm client:load formId="contact" title="Contact Us" fields={[
 *     { name: "name", label: "Name", type: "text", required: true },
 *     { name: "email", label: "Email", type: "email", required: true },
 *     { name: "message", label: "Message", type: "textarea", required: true },
 *   ]} submitText="Send" successMessage="Thanks — we'll be in touch!" />
 *
 * Extra field types (KLE-1208 D):
 *   { name: "phone", label: "Phone", type: "phone" }            country code picker + light format check
 *   { name: "slot", label: "Preferred", type: "radio", options: ["Morning", "Evening"] }
 *   { name: "day", label: "Date", type: "date", min: "today" }  also "time" and "datetime"
 *   { name: "source", label: "Source", type: "hidden", param: "utm" }  records utm_* / gclid / referrer
 * "tel" stays a plain input on purpose: forms already published keep their exact look.
 * Files (photos, CV, any document): `{ name: "photos", label: "Photos", type: "file",
 * accept: "image/*", multiple: true }`. Kleap stores them privately and the owner
 * sees them in the dashboard and in the notification e-mail. Limits: 10 MB per
 * file, 25 MB and 10 files per message; programs and scripts are refused.
 */

export interface KleapFormField {
  name: string;
  label: string;
  type?:
    | "text"
    | "email"
    | "tel"
    | "url"
    | "number"
    | "textarea"
    | "select"
    | "checkbox"
    | "radio"
    | "date"
    | "time"
    | "datetime"
    | "phone"
    | "hidden"
    | "file";
  placeholder?: string;
  /** file: allowed types, as the HTML attribute ("image/*", ".pdf,.doc,.docx"). */
  accept?: string;
  /** file: let the visitor pick several files. */
  multiple?: boolean;
  required?: boolean;
  // A select option is either a bare string or the standard {value,label} pair.
  // The type used to allow only strings while the model writes the pair — the
  // shape every React/HTML tutorial uses — and the component then rendered the
  // OBJECT as a child: "Objects are not valid as a React child (found: object
  // with keys {value, label})", which fails `astro build` and ships NO site at
  // all. Accepting both is one line here and removes a total build failure.
  options?: (string | { value: string; label: string })[]; // for select / radio
  rows?: number; // for textarea
  /** date / time / datetime bounds. "today" = the visitor's current date. */
  min?: string;
  max?: string;
  /** phone: ISO country preselected (e.g. "CH"). Default follows the site language. */
  defaultCountry?: string;
  /** hidden: fixed value used when the URL carries nothing. */
  value?: string;
  /**
   * hidden: URL query parameter to copy (default: the field name). "utm" =
   * every utm_* parameter plus gclid / fbclid, else the referring site, else "direct".
   */
  param?: string;
}

export interface KleapFormProps {
  /** Logical form name shown in the dashboard, e.g. "contact" | "newsletter" | "booking". */
  formId: string;
  title?: string;
  description?: string;
  fields: KleapFormField[];
  submitText?: string;
  successMessage?: string;
  className?: string;
  /** Language of the form's own texts. Default: the site's. */
  lang?: string;
  /** Called once the message is stored (the cart empties itself then). */
  onSent?: () => void;
}

/**
 * Textes par défaut dans la langue du SITE (même résolution que KleapAuth :
 * PUBLIC_KLEAP_LANG estampé au build → <html lang> → anglais). Banc qualité
 * KLE-548 : sur des sites français, la relecture visuelle relevait « Select… »
 * et « Sending… » en anglais au milieu d'une page en français.
 */
const FORM_STRINGS: Record<
  string,
  {
    select: string;
    sending: string;
    error: string;
    submit: string;
    success: string;
    phoneInvalid: string;
    country: string;
    fileTooBig: string;
    fileType: string;
    tooManyFiles: string;
    busy: string;
  }
> = {
  en: {
    phoneInvalid: "Please enter a valid phone number.",
    country: "Country code",
    select: "Select…",
    sending: "Sending…",
    error: "Something went wrong — please try again.",
    submit: "Submit",
    success: "Thank you! Your submission has been received.",
    fileTooBig: "A file is too large (max 10 MB per file, 25 MB in total).",
    fileType: "This type of file is not accepted.",
    tooManyFiles: "Too many files (max 10).",
    busy: "Too many messages sent — please try again later.",
  },
  fr: {
    phoneInvalid: "Merci d'indiquer un numéro de téléphone valide.",
    country: "Indicatif",
    select: "Choisir…",
    sending: "Envoi…",
    error: "Une erreur est survenue — merci de réessayer.",
    submit: "Envoyer",
    success: "Merci ! Votre message a bien été reçu.",
    fileTooBig:
      "Un fichier est trop lourd (10 Mo maximum par fichier, 25 Mo au total).",
    fileType: "Ce type de fichier n'est pas accepté.",
    tooManyFiles: "Trop de fichiers (10 maximum).",
    busy: "Trop d'envois — merci de réessayer plus tard.",
  },
  es: {
    phoneInvalid: "Introduce un número de teléfono válido.",
    country: "Prefijo",
    select: "Elegir…",
    sending: "Enviando…",
    error: "Algo salió mal — inténtalo de nuevo.",
    submit: "Enviar",
    success: "¡Gracias! Hemos recibido tu mensaje.",
    fileTooBig:
      "Un archivo es demasiado grande (máx. 10 MB por archivo, 25 MB en total).",
    fileType: "Este tipo de archivo no se acepta.",
    tooManyFiles: "Demasiados archivos (máx. 10).",
    busy: "Demasiados envíos — inténtalo más tarde.",
  },
  de: {
    phoneInvalid: "Bitte geben Sie eine gültige Telefonnummer ein.",
    country: "Vorwahl",
    select: "Auswählen…",
    sending: "Wird gesendet…",
    error: "Etwas ist schiefgelaufen — bitte erneut versuchen.",
    submit: "Senden",
    success: "Danke! Ihre Nachricht ist eingegangen.",
    fileTooBig:
      "Eine Datei ist zu groß (max. 10 MB pro Datei, 25 MB insgesamt).",
    fileType: "Dieser Dateityp wird nicht akzeptiert.",
    tooManyFiles: "Zu viele Dateien (max. 10).",
    busy: "Zu viele Sendungen — bitte später erneut versuchen.",
  },
  it: {
    phoneInvalid: "Inserisci un numero di telefono valido.",
    country: "Prefisso",
    select: "Scegli…",
    sending: "Invio…",
    error: "Qualcosa è andato storto — riprova.",
    submit: "Invia",
    success: "Grazie! Abbiamo ricevuto il tuo messaggio.",
    fileTooBig:
      "Un file è troppo grande (max 10 MB per file, 25 MB in totale).",
    fileType: "Questo tipo di file non è accettato.",
    tooManyFiles: "Troppi file (max 10).",
    busy: "Troppi invii — riprova più tardi.",
  },
  pt: {
    phoneInvalid: "Introduza um número de telefone válido.",
    country: "Indicativo",
    select: "Escolher…",
    sending: "Enviando…",
    error: "Algo deu errado — tente novamente.",
    submit: "Enviar",
    success: "Obrigado! Recebemos a sua mensagem.",
    fileTooBig:
      "Um arquivo é grande demais (máx. 10 MB por arquivo, 25 MB no total).",
    fileType: "Este tipo de arquivo não é aceito.",
    tooManyFiles: "Arquivos demais (máx. 10).",
    busy: "Envios demais — tente novamente mais tarde.",
  },
  nl: {
    phoneInvalid: "Vul een geldig telefoonnummer in.",
    country: "Landcode",
    select: "Kiezen…",
    sending: "Verzenden…",
    error: "Er ging iets mis — probeer het opnieuw.",
    submit: "Verzenden",
    success: "Bedankt! We hebben je bericht ontvangen.",
    fileTooBig:
      "Een bestand is te groot (max. 10 MB per bestand, 25 MB in totaal).",
    fileType: "Dit bestandstype wordt niet geaccepteerd.",
    tooManyFiles: "Te veel bestanden (max. 10).",
    busy: "Te veel verzendingen — probeer het later opnieuw.",
  },
  ar: {
    phoneInvalid: "يرجى إدخال رقم هاتف صحيح.",
    country: "رمز البلد",
    select: "اختر…",
    sending: "جارٍ الإرسال…",
    error: "حدث خطأ ما، يرجى المحاولة مرة أخرى.",
    submit: "إرسال",
    success: "شكرًا لك! وصلتنا رسالتك.",
    fileTooBig:
      "أحد الملفات كبير جدًا (الحد الأقصى 10 ميغابايت لكل ملف و25 ميغابايت إجمالًا).",
    fileType: "هذا النوع من الملفات غير مقبول.",
    tooManyFiles: "عدد الملفات كبير جدًا (10 كحد أقصى).",
    busy: "رسائل كثيرة جدًا، يرجى المحاولة لاحقًا.",
  },
  fa: {
    phoneInvalid: "لطفاً یک شماره تلفن معتبر وارد کنید.",
    country: "کد کشور",
    select: "انتخاب کنید…",
    sending: "در حال ارسال…",
    error: "مشکلی پیش آمد، لطفاً دوباره تلاش کنید.",
    submit: "ارسال",
    success: "سپاس! پیام شما دریافت شد.",
    fileTooBig:
      "یکی از فایل‌ها خیلی بزرگ است (حداکثر ۱۰ مگابایت برای هر فایل و ۲۵ مگابایت در مجموع).",
    fileType: "این نوع فایل پذیرفته نمی‌شود.",
    tooManyFiles: "تعداد فایل‌ها زیاد است (حداکثر ۱۰).",
    busy: "پیام‌های زیادی ارسال شده، لطفاً بعداً تلاش کنید.",
  },
  ur: {
    phoneInvalid: "براہ کرم درست فون نمبر درج کریں۔",
    country: "ملک کا کوڈ",
    select: "منتخب کریں…",
    sending: "بھیجا جا رہا ہے…",
    error: "کچھ غلط ہو گیا، براہ کرم دوبارہ کوشش کریں۔",
    submit: "بھیجیں",
    success: "شکریہ! آپ کا پیغام موصول ہو گیا۔",
    fileTooBig: "ایک فائل بہت بڑی ہے (ہر فائل زیادہ سے زیادہ 10 MB، کل 25 MB)۔",
    fileType: "اس قسم کی فائل قبول نہیں کی جاتی۔",
    tooManyFiles: "بہت زیادہ فائلیں (زیادہ سے زیادہ 10)۔",
    busy: "بہت زیادہ پیغامات بھیجے گئے، براہ کرم بعد میں کوشش کریں۔",
  },
  tr: {
    phoneInvalid: "Lütfen geçerli bir telefon numarası girin.",
    country: "Ülke kodu",
    select: "Seçin…",
    sending: "Gönderiliyor…",
    error: "Bir sorun oluştu, lütfen tekrar deneyin.",
    submit: "Gönder",
    success: "Teşekkürler! Mesajınızı aldık.",
    fileTooBig:
      "Bir dosya çok büyük (dosya başına en fazla 10 MB, toplam 25 MB).",
    fileType: "Bu dosya türü kabul edilmiyor.",
    tooManyFiles: "Çok fazla dosya (en fazla 10).",
    busy: "Çok fazla gönderim yapıldı, lütfen daha sonra tekrar deneyin.",
  },
  vi: {
    phoneInvalid: "Vui lòng nhập số điện thoại hợp lệ.",
    country: "Mã quốc gia",
    select: "Chọn…",
    sending: "Đang gửi…",
    error: "Đã xảy ra lỗi, vui lòng thử lại.",
    submit: "Gửi",
    success: "Cảm ơn bạn! Chúng tôi đã nhận được tin nhắn.",
    fileTooBig: "Có tệp quá lớn (tối đa 10 MB mỗi tệp, tổng cộng 25 MB).",
    fileType: "Loại tệp này không được chấp nhận.",
    tooManyFiles: "Quá nhiều tệp (tối đa 10).",
    busy: "Đã gửi quá nhiều, vui lòng thử lại sau.",
  },
  id: {
    phoneInvalid: "Masukkan nomor telepon yang valid.",
    country: "Kode negara",
    select: "Pilih…",
    sending: "Mengirim…",
    error: "Terjadi kesalahan, silakan coba lagi.",
    submit: "Kirim",
    success: "Terima kasih! Pesan Anda sudah kami terima.",
    fileTooBig:
      "Ada file yang terlalu besar (maks. 10 MB per file, total 25 MB).",
    fileType: "Jenis file ini tidak diterima.",
    tooManyFiles: "Terlalu banyak file (maks. 10).",
    busy: "Terlalu banyak pesan terkirim, silakan coba lagi nanti.",
  },
  zh: {
    phoneInvalid: "请输入有效的电话号码。",
    country: "国家/地区代码",
    select: "请选择…",
    sending: "正在发送…",
    error: "出了点问题，请重试。",
    submit: "提交",
    success: "谢谢！我们已收到您的信息。",
    fileTooBig: "文件过大（每个文件最大 10 MB，总计最大 25 MB）。",
    fileType: "不接受此类型的文件。",
    tooManyFiles: "文件过多（最多 10 个）。",
    busy: "发送次数过多，请稍后再试。",
  },
  ja: {
    phoneInvalid: "有効な電話番号を入力してください。",
    country: "国番号",
    select: "選択してください…",
    sending: "送信中…",
    error: "エラーが発生しました。もう一度お試しください。",
    submit: "送信",
    success: "ありがとうございます。送信を受け付けました。",
    fileTooBig: "ファイルが大きすぎます（1ファイル最大10MB、合計25MBまで）。",
    fileType: "この形式のファイルは受け付けていません。",
    tooManyFiles: "ファイルが多すぎます（最大10件）。",
    busy: "送信回数が多すぎます。しばらくしてからお試しください。",
  },
  ko: {
    phoneInvalid: "올바른 전화번호를 입력해 주세요.",
    country: "국가 번호",
    select: "선택…",
    sending: "보내는 중…",
    error: "문제가 발생했습니다. 다시 시도해 주세요.",
    submit: "보내기",
    success: "감사합니다! 메시지가 접수되었습니다.",
    fileTooBig: "파일이 너무 큽니다(파일당 최대 10MB, 전체 25MB).",
    fileType: "이 파일 형식은 사용할 수 없습니다.",
    tooManyFiles: "파일이 너무 많습니다(최대 10개).",
    busy: "너무 많이 보냈습니다. 나중에 다시 시도해 주세요.",
  },
  th: {
    phoneInvalid: "กรุณากรอกหมายเลขโทรศัพท์ที่ถูกต้อง",
    country: "รหัสประเทศ",
    select: "เลือก…",
    sending: "กำลังส่ง…",
    error: "เกิดข้อผิดพลาด กรุณาลองอีกครั้ง",
    submit: "ส่ง",
    success: "ขอบคุณ! เราได้รับข้อความของคุณแล้ว",
    fileTooBig: "ไฟล์มีขนาดใหญ่เกินไป (สูงสุด 10 MB ต่อไฟล์ รวม 25 MB)",
    fileType: "ไม่รองรับไฟล์ประเภทนี้",
    tooManyFiles: "ไฟล์มากเกินไป (สูงสุด 10 ไฟล์)",
    busy: "ส่งข้อความมากเกินไป กรุณาลองใหม่ภายหลัง",
  },
  ru: {
    phoneInvalid: "Введите корректный номер телефона.",
    country: "Код страны",
    select: "Выберите…",
    sending: "Отправка…",
    error: "Что-то пошло не так, попробуйте ещё раз.",
    submit: "Отправить",
    success: "Спасибо! Мы получили ваше сообщение.",
    fileTooBig: "Файл слишком большой (до 10 МБ на файл, до 25 МБ всего).",
    fileType: "Этот тип файла не принимается.",
    tooManyFiles: "Слишком много файлов (не более 10).",
    busy: "Слишком много отправок, попробуйте позже.",
  },
  pl: {
    phoneInvalid: "Podaj prawidłowy numer telefonu.",
    country: "Kierunkowy",
    select: "Wybierz…",
    sending: "Wysyłanie…",
    error: "Coś poszło nie tak, spróbuj ponownie.",
    submit: "Wyślij",
    success: "Dziękujemy! Otrzymaliśmy Twoją wiadomość.",
    fileTooBig: "Plik jest za duży (maks. 10 MB na plik, łącznie 25 MB).",
    fileType: "Ten typ pliku nie jest akceptowany.",
    tooManyFiles: "Za dużo plików (maks. 10).",
    busy: "Zbyt wiele wysłanych wiadomości, spróbuj później.",
  },
  el: {
    phoneInvalid: "Εισαγάγετε έναν έγκυρο αριθμό τηλεφώνου.",
    country: "Κωδικός χώρας",
    select: "Επιλέξτε…",
    sending: "Αποστολή…",
    error: "Κάτι πήγε στραβά, δοκιμάστε ξανά.",
    submit: "Υποβολή",
    success: "Ευχαριστούμε! Λάβαμε το μήνυμά σας.",
    fileTooBig:
      "Ένα αρχείο είναι πολύ μεγάλο (έως 10 MB ανά αρχείο, 25 MB συνολικά).",
    fileType: "Αυτός ο τύπος αρχείου δεν γίνεται δεκτός.",
    tooManyFiles: "Πάρα πολλά αρχεία (έως 10).",
    busy: "Πάρα πολλές αποστολές, δοκιμάστε αργότερα.",
  },
  sq: {
    phoneInvalid: "Shkruani një numër telefoni të vlefshëm.",
    country: "Kodi i shtetit",
    select: "Zgjidhni…",
    sending: "Duke dërguar…",
    error: "Diçka shkoi keq, provoni përsëri.",
    submit: "Dërgo",
    success: "Faleminderit! E morëm mesazhin tuaj.",
    fileTooBig:
      "Një skedar është shumë i madh (maks. 10 MB për skedar, 25 MB gjithsej).",
    fileType: "Ky lloj skedari nuk pranohet.",
    tooManyFiles: "Shumë skedarë (maks. 10).",
    busy: "Shumë dërgime, provoni më vonë.",
  },
};

function resolveFormLang(lang?: string): string {
  let raw = (lang || "").trim();
  try {
    raw ||= (
      ((import.meta as any).env?.PUBLIC_KLEAP_LANG as string) || ""
    ).trim();
  } catch {
    /* import.meta.env indisponible */
  }
  if (!raw && typeof document !== "undefined") {
    raw = (document.documentElement.getAttribute("lang") || "").trim();
  }
  const code = raw.toLowerCase().split("-")[0];
  return Object.prototype.hasOwnProperty.call(FORM_STRINGS, code) ? code : "en";
}

const FORMS_ENDPOINT =
  // PUBLIC_FORMS_API_URL lets self-hosted/staging override; defaults to prod.
  (import.meta as any).env?.PUBLIC_FORMS_API_URL || "https://form.kleap.co";

function resolveAppId(): string {
  // 1) Inlined at build (PUBLIC_* — only inside Vite-processed islands).
  const fromEnv = (import.meta as any).env?.PUBLIC_APP_ID;
  if (fromEnv) return String(fromEnv);
  if (typeof window !== "undefined") {
    // 2) window._kleap.id — injected on EVERY deployed Kleap page by /_kleap.js.
    //    The reliable post-deploy source: works even in plain public assets (no
    //    import.meta.env there) and on {slug}.kleap.io (Origin isn't a custom
    //    domain the form endpoint can resolve).
    const fromKleap = (window as any)._kleap?.id;
    if (fromKleap) return String(fromKleap);
    // 3) ?app_id= on the URL (used by the live preview).
    const fromUrl = new URLSearchParams(window.location.search).get("app_id");
    if (fromUrl) return fromUrl;
  }
  // 4) Empty → the server resolves the app from the Origin hostname (custom domains).
  return "";
}

/* ───────────── Extra field types (KLE-1208 D) ───────────── */

/** ISO code + dial code: common markets first, then every other country. */
const COMMON_COUNTRIES =
  "CH41 FR33 BE32 LU352 MC377 DE49 AT43 IT39 ES34 PT351 NL31 GB44 IE353 US1 CA1 BR55 MX52 AR54 CO57 CL56 PE51 MA212 DZ213 TN216 SN221 CI225 CM237 PL48 SE46 NO47 DK45 FI358 GR30 RO40 TR90 IL972 AE971 SA966 IN91 CN86 JP81 AU61 ZA27";
const OTHER_COUNTRIES =
  "AC247 AD376 AF93 AG1 AI1 AL355 AM374 AO244 AS1 AW297 AX358 AZ994 BA387 BB1 BD880 BF226 BG359 BH973 BI257 BJ229 GP590 BL590 BM1 BN673 BO591 CW599 BQ599 BS1 BT975 BW267 BY375 BZ501 CC61 CD243 CF236 CG242 CK682 CR506 CU53 CV238 CX61 CY357 CZ420 DJ253 DM1 DO1 EC593 EE372 EG20 EH212 ER291 ET251 FJ679 FK500 FM691 FO298 GA241 GD1 GE995 GF594 GG44 GH233 GI350 GL299 GM220 GN224 GQ240 GT502 GU1 GW245 GY592 HK852 HN504 HR385 HT509 HU36 ID62 IM44 IO246 IQ964 IR98 IS354 JE44 JM1 JO962 KE254 KG996 KH855 KI686 KM269 KN1 KP850 KR82 KW965 KY1 RU7 KZ7 LA856 LB961 LC1 LI423 LK94 LR231 LS266 LT370 LV371 LY218 MD373 ME382 MF590 MG261 MH692 MK389 ML223 MM95 MN976 MO853 MP1 MQ596 MR222 MS1 MT356 MU230 MV960 MW265 MY60 MZ258 NA264 NC687 NE227 NF672 NG234 NI505 NP977 NR674 NU683 NZ64 OM968 PA507 PF689 PG675 PH63 PK92 PM508 PR1 PS970 PW680 PY595 QA974 RE262 RS381 RW250 SB677 SC248 SD249 SG65 SH290 SI386 SJ47 SK421 SL232 SM378 SO252 SR597 SS211 ST239 SV503 SX1 SY963 SZ268 TC1 TD235 TG228 TH66 TJ992 TK690 TL670 TM993 TO676 TT1 TV688 TW886 TZ255 UA380 UG256 UY598 UZ998 VA39 VC1 VE58 VG1 VI1 VN84 VU678 WF681 WS685 XK383 YE967 YT262 ZM260 ZW263";

/** [ISO, dial code, flag]. */
export const PHONE_COUNTRIES: ReadonlyArray<readonly [string, string, string]> =
  `${COMMON_COUNTRIES} ${OTHER_COUNTRIES}`.split(" ").map((c) => {
    const iso = c.slice(0, 2);
    const flag = String.fromCodePoint(
      ...[...iso].map((l) => 0x1f1a5 + l.charCodeAt(0)),
    );
    return [iso, `+${c.slice(2)}`, flag] as const;
  });

/** Here the leading 0 belongs to the number: +39 06…, +225 07…, +229 01…. */
const ZERO_IS_PART = ["IT", "SM", "VA", "CI", "BJ", "BF", "CG", "TJ"];
/** What people dial inside these countries, and never after the country code. */
const OTHER_TRUNK: Record<string, RegExp> = {
  RU: /^8(?=(?:\D*\d){10}\D*$)/,
  KZ: /^8(?=(?:\D*\d){10}\D*$)/,
  BY: /^8\D*0(?=(?:\D*\d){9}\D*$)/,
  TM: /^8(?=(?:\D*\d){8}\D*$)/,
  HU: /^06/,
  // Eight digits in Gabon start with a real 0, nine with a trunk one.
  GA: /^0(?=(?:\D*\d){8}\D*$)/,
};

const LANG_DEFAULT_COUNTRY: Record<string, string> = {
  en: "US",
  fr: "FR",
  es: "ES",
  de: "DE",
  it: "IT",
  pt: "PT",
  nl: "NL",
  // Spoken in one country above all. Not Arabic: its twenty countries are told
  // apart by the visitor's clock below.
  fa: "IR",
  ur: "PK",
  hi: "IN",
  tr: "TR",
  vi: "VN",
  id: "ID",
  th: "TH",
  zh: "CN",
  ja: "JP",
  ko: "KR",
  ru: "RU",
  uk: "UA",
  pl: "PL",
  cs: "CZ",
  ro: "RO",
  hu: "HU",
  bg: "BG",
  el: "GR",
  sq: "AL",
  he: "IL",
  sv: "SE",
  da: "DK",
  no: "NO",
  nb: "NO",
  fi: "FI",
};

/** Last part of the clock's name ("Asia/Riyadh") → the country it belongs to. */
const CLOCK_COUNTRY =
  "SA:Riyadh AE:Dubai QA:Qatar KW:Kuwait BH:Bahrain OM:Muscat YE:Aden IQ:Baghdad JO:Amman LB:Beirut SY:Damascus PS:Gaza PS:Hebron IL:Jerusalem EG:Cairo LY:Tripoli TN:Tunis DZ:Algiers MA:Casablanca SD:Khartoum MR:Nouakchott IR:Tehran AF:Kabul PK:Karachi IN:Kolkata IN:Calcutta BD:Dhaka NP:Kathmandu NP:Katmandu LK:Colombo TH:Bangkok VN:Ho_Chi_Minh VN:Saigon ID:Jakarta ID:Makassar MY:Kuala_Lumpur SG:Singapore PH:Manila KH:Phnom_Penh CN:Shanghai HK:Hong_Kong TW:Taipei JP:Tokyo KR:Seoul KZ:Almaty UZ:Tashkent GE:Tbilisi AM:Yerevan AZ:Baku AU:Sydney AU:Melbourne AU:Brisbane AU:Perth AU:Adelaide NZ:Auckland NG:Lagos GH:Accra KE:Nairobi ZA:Johannesburg SN:Dakar CI:Abidjan CM:Douala CD:Kinshasa CD:Lubumbashi CG:Brazzaville GA:Libreville BJ:Porto-Novo TG:Lome BF:Ouagadougou ML:Bamako NE:Niamey GN:Conakry TD:Ndjamena MG:Antananarivo RW:Kigali UG:Kampala TZ:Dar_es_Salaam ET:Addis_Ababa AO:Luanda MZ:Maputo ZW:Harare ZM:Lusaka RE:Reunion GB:London IE:Dublin FR:Paris BE:Brussels LU:Luxembourg MC:Monaco CH:Zurich DE:Berlin AT:Vienna IT:Rome ES:Madrid ES:Canary PT:Lisbon NL:Amsterdam PL:Warsaw CZ:Prague SK:Bratislava HU:Budapest RO:Bucharest BG:Sofia GR:Athens TR:Istanbul UA:Kiev UA:Kyiv RU:Moscow SE:Stockholm NO:Oslo DK:Copenhagen FI:Helsinki RS:Belgrade HR:Zagreb SI:Ljubljana BA:Sarajevo MK:Skopje AL:Tirane MD:Chisinau MX:Mexico_City MX:Monterrey MX:Tijuana CO:Bogota PE:Lima CL:Santiago AR:Buenos_Aires AR:Cordoba VE:Caracas EC:Guayaquil BO:La_Paz PY:Asuncion UY:Montevideo BR:Sao_Paulo BR:Fortaleza BR:Bahia BR:Recife BR:Manaus PA:Panama CR:Costa_Rica GT:Guatemala SV:El_Salvador HN:Tegucigalpa NI:Managua CU:Havana DO:Santo_Domingo PR:Puerto_Rico HT:Port-au-Prince GP:Guadeloupe MQ:Martinique GF:Cayenne";

function countryOfClock(timeZone: string | undefined): string | null {
  const city = String(timeZone || "")
    .split("/")
    .pop();
  const hit = CLOCK_COUNTRY.split(" ").find((x) => x.slice(3) === city);
  return knownCountry(hit?.slice(0, 2));
}

function knownCountry(code: string | undefined | null): string | null {
  const c = String(code || "").toUpperCase();
  return PHONE_COUNTRIES.some(([iso]) => iso === c) ? c : null;
}

/** Full language tag of the site ("fr-CH" | "fr" | ""). */
function resolveSiteLangTag(): string {
  let raw = "";
  try {
    raw = (
      ((import.meta as any).env?.PUBLIC_KLEAP_LANG as string) || ""
    ).trim();
  } catch {
    /* import.meta.env indisponible */
  }
  if (!raw && typeof document !== "undefined") {
    raw = (document.documentElement.getAttribute("lang") || "").trim();
  }
  return raw;
}

/**
 * The country of the phone number the site itself shows (`tel:+233…`,
 * `wa.me/233…`): a workshop in Accra is called from Ghana. Nothing for +1,
 * which twenty-five countries share.
 */
export function countryOfNumbers(links: readonly string[]): string | null {
  for (const link of links) {
    const digits =
      /(?:^tel:(?:\+|00)|wa\.me\/\+?|[?&]phone=(?:\+|%2B)?)([\d\s().-]{7,})/i
        .exec(link.replace(/%20/g, " "))?.[1]
        .replace(/\D/g, "");
    if (!digits || digits.length < 8 || digits[0] === "1") continue;
    if (/^77/.test(digits)) return "KZ";
    let best: readonly [string, string, string] | null = null;
    for (const c of PHONE_COUNTRIES)
      if (
        digits.startsWith(c[1].slice(1)) &&
        c[1].length > (best?.[1].length ?? 0)
      )
        best = c;
    if (best) return best[0];
  }
  return null;
}

/**
 * Country preselected in the phone picker: explicit field setting, else the
 * region of the site language ("fr-CH" → CH), else the country of the number
 * the site shows, else the visitor's browser region when it speaks the site
 * language (a Swiss visitor on a French site → CH), else the country of the
 * visitor's clock (an Arabic site read in Riyadh → SA), else the language's
 * main country. "en-US" and "fr-FR" are what browsers ship with, in Lagos and
 * in Dakar too: the clock goes before them.
 */
export function defaultPhoneCountry(
  siteLangTag: string,
  explicit?: string,
  browserLangs: readonly string[] = [],
  siteNumbers: readonly string[] = [],
  timeZone?: string,
): string {
  const fixed = knownCountry(explicit);
  if (fixed) return fixed;
  const [lang, region] = siteLangTag.toLowerCase().split(/[-_]/);
  const fromSite = knownCountry(region);
  if (fromSite) return fromSite;
  const fromNumber = countryOfNumbers(siteNumbers);
  if (fromNumber) return fromNumber;
  let shipped: string | null = null;
  for (const tag of browserLangs) {
    const [bl, br] = String(tag).toLowerCase().split(/[-_]/);
    if (bl === (lang || bl)) {
      const fromBrowser = knownCountry(br);
      if (!fromBrowser) continue;
      if (fromBrowser !== LANG_DEFAULT_COUNTRY[bl]) return fromBrowser;
      shipped ||= fromBrowser;
    }
  }
  return (
    countryOfClock(timeZone) || shipped || LANG_DEFAULT_COUNTRY[lang] || "US"
  );
}

/** Light check: 6 to 15 digits, only phone punctuation. Never stricter. */
export function isPlausiblePhone(raw: string): boolean {
  const v = raw.trim();
  if (!v) return true; // emptiness is `required`'s job
  if (!/^[+]?[\d\s().\-/]+$/.test(v)) return false;
  const digits = v.replace(/\D/g, "").length;
  return digits >= 6 && digits <= 15;
}

/**
 * The value stored for a phone field: "+41 79 123 45 67". A number typed in
 * international form (+… or 00…) keeps its own code; a national one gets the
 * picked code and loses its trunk 0, where that 0 is not part of the number.
 */
export function formatPhoneValue(country: string, raw: string): string {
  const v = raw.trim().replace(/\s+/g, " ");
  if (!v) return "";
  if (v.startsWith("+")) return v;
  if (v.startsWith("00")) return `+${v.slice(2).trim()}`;
  const entry = PHONE_COUNTRIES.find(([iso]) => iso === country);
  if (!entry) return v;
  const trunk = OTHER_TRUNK[country] ?? /^0/;
  const national = ZERO_IS_PART.includes(country)
    ? v
    : v.replace(trunk, "").replace(/^[\s.\-/]+/, "");
  return `${entry[1]} ${national}`;
}

const UTM_KEYS = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "gclid",
  "fbclid",
];

/**
 * Value of a hidden field. `param` (default: the field name) is read from the
 * page URL; "utm" collects every campaign parameter, else names the referring
 * site, else "direct". Falls back to the field's fixed `value`.
 */
export function resolveHiddenValue(
  field: Pick<KleapFormField, "name" | "param" | "value">,
  search: string,
  referrer = "",
  ownHost = "",
): string {
  const params = new URLSearchParams(search);
  const param = (field.param || field.name || "").trim();
  if (param.toLowerCase() === "utm") {
    const parts = UTM_KEYS.flatMap((k) => {
      const v = (params.get(k) || "").trim();
      return v ? [`${k}=${v.slice(0, 200)}`] : [];
    });
    if (parts.length) return parts.join(", ");
    if (field.value) return field.value;
    try {
      const host = referrer ? new URL(referrer).hostname : "";
      if (host && host !== ownHost) return host.replace(/^www\./, "");
    } catch {
      /* referrer illisible */
    }
    return "direct";
  }
  const fromUrl = param ? (params.get(param) || "").trim() : "";
  return fromUrl ? fromUrl.slice(0, 500) : field.value || "";
}

/** "today" → the visitor's local date (YYYY-MM-DD), anything else untouched. */
function resolveBound(
  bound: string | undefined,
  type: string,
): string | undefined {
  if (bound !== "today") return bound;
  const d = new Date();
  const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  if (type === "datetime") return `${day}T00:00`;
  return type === "date" ? day : undefined;
}

function optionPair(o: string | { value: string; label: string }) {
  return typeof o === "string"
    ? { value: o, label: o }
    : { value: o.value, label: o.label };
}

function PhoneInput({
  field,
  id,
  className,
  lang,
}: {
  field: KleapFormField;
  id: string;
  className: string;
  lang: string;
}) {
  const t = FORM_STRINGS[lang] || FORM_STRINGS.en;
  const [country, setCountry] = useState(() =>
    defaultPhoneCountry(resolveSiteLangTag(), field.defaultCountry),
  );
  const [number, setNumber] = useState("");
  const [showError, setShowError] = useState(false);
  // Names in the visitor's language: two hundred flags are not enough to find
  // one's country. Added in the browser, the server may spell them otherwise.
  const [names, setNames] = useState<Record<string, string>>({});
  const touched = useRef(false);
  const errorId = `${id}_error`;
  useEffect(() => {
    try {
      const of = new Intl.DisplayNames([lang], { type: "region" });
      setNames(
        Object.fromEntries(
          PHONE_COUNTRIES.map(([iso]) => [iso, of.of(iso) || iso]),
        ),
      );
    } catch {
      /* old browser: flag and code only */
    }
  }, [lang]);
  const ordered = [...PHONE_COUNTRIES];
  if (names.GH) {
    const common = COMMON_COUNTRIES.split(" ").length;
    ordered.push(
      ...ordered
        .splice(common)
        .sort((a, b) => names[a[0]].localeCompare(names[b[0]], lang)),
    );
  }
  useEffect(() => {
    // The browser region is only known client-side: refine after hydration.
    if (touched.current || typeof navigator === "undefined") return;
    setCountry(
      defaultPhoneCountry(
        resolveSiteLangTag(),
        field.defaultCountry,
        navigator.languages || [navigator.language],
        [...document.querySelectorAll("a[href]")].map(
          (a) => a.getAttribute("href") || "",
        ),
        Intl.DateTimeFormat().resolvedOptions().timeZone,
      ),
    );
  }, [field.defaultCountry]);
  return (
    <>
      <div className="flex gap-2">
        <select
          aria-label={[t.country, names[country]].filter(Boolean).join(": ")}
          value={country}
          onChange={(e) => {
            touched.current = true;
            setCountry(e.target.value);
          }}
          className={`${className} w-26 shrink-0`}
        >
          {ordered.map(([iso, dial, flag]) => (
            <option key={iso} value={iso}>
              {/* The closed box has room for the code only: "+1 Unit" was read
                  as a mistake. The name is there as soon as the list opens. */}
              {iso === country
                ? `${flag} ${dial}`
                : `${flag} ${dial} ${names[iso] ?? ""}`.trim()}
            </option>
          ))}
        </select>
        <input
          id={id}
          type="tel"
          inputMode="tel"
          autoComplete="tel-national"
          required={field.required}
          placeholder={field.placeholder}
          value={number}
          aria-invalid={showError || undefined}
          aria-describedby={showError ? errorId : undefined}
          onChange={(e) => {
            setNumber(e.target.value);
            const ok = isPlausiblePhone(e.target.value);
            e.target.setCustomValidity(ok ? "" : t.phoneInvalid);
            if (ok) setShowError(false);
          }}
          onBlur={(e) => {
            if (!isPlausiblePhone(e.target.value)) setShowError(true);
          }}
          onInvalid={(e) => {
            // Our own message under the field: the browser bubble covered the
            // next field on mobile. An empty required field keeps the browser's.
            if (e.currentTarget.validity.customError) {
              e.preventDefault();
              setShowError(true);
              e.currentTarget.focus();
            }
          }}
          className={`${className} min-w-0 flex-1`}
        />
        <input
          type="hidden"
          name={field.name}
          value={formatPhoneValue(country, number)}
        />
      </div>
      {showError && (
        <p id={errorId} className="text-sm text-[#b91c1c]">
          {t.phoneInvalid}
        </p>
      )}
    </>
  );
}

/**
 * A hidden field the page can also fill by itself. A cart written in a plain
 * <script> does `input[name="order"].value = "2 × Blue mug"`, often before the
 * form is hydrated. With a React `value` that text was put back to the initial
 * one, so the owner received an order that did not say what was ordered
 * (KLE-1057). The value is therefore written by hand, only when it changes.
 */
function HiddenInput({ name, value }: { name: string; value: string }) {
  const ref = useRef<HTMLInputElement>(null);
  const written = useRef<string | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || written.current === value) return;
    // First pass: what the page's own script already put there stays.
    if (written.current !== null || !el.value) el.value = value;
    written.current = value;
  }, [value]);
  return <input ref={ref} type="hidden" name={name} />;
}

/* ───────────── Colours of the section the form sits in ───────────── */

type Rgba = readonly [number, number, number, number];

/** How far apart two opaque colours are, 1 (same) to 21 (black on white). */
function contrast(a: Rgba, b: Rgba): number {
  const light = (c: Rgba) => {
    const [r, g, bl] = c.slice(0, 3).map((v) => {
      const x = v / 255;
      return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl + 0.05;
  };
  const [x, y] = [light(a), light(b)];
  return Math.max(x, y) / Math.min(x, y);
}

/**
 * The form wears the theme's colours. A cream section on a dark site then got
 * black boxes, and a dark band got a button of its own colour that nobody saw
 * (6 and 5 forms of 66, 2026-12-27). The labels are readable in both cases:
 * they take the section's text colour, so the boxes and the button take it too.
 * A colour the site chose itself is never touched.
 */
export function formLook(c: {
  behind: Rgba | null;
  text: Rgba | null;
  /** Colour of the theme's page and buttons; null when the site chose its own. */
  box: Rgba | null;
  button: Rgba | null;
}): { boxes: boolean; button?: { backgroundColor: string; color: string } } {
  if (!c.behind || !c.text || contrast(c.text, c.behind) < 4.5)
    return { boxes: false };
  const rgb = (x: Rgba) => `rgb(${x[0]}, ${x[1]}, ${x[2]})`;
  return {
    boxes: !!c.box && contrast(c.box, c.behind) >= 4,
    ...(c.button && contrast(c.button, c.behind) < 1.5
      ? { button: { backgroundColor: rgb(c.text), color: rgb(c.behind) } }
      : {}),
  };
}

/** Any CSS colour, oklch included, as the screen paints it. */
function painted(color: string): Rgba | null {
  const ctx = color
    ? document
        .createElement("canvas")
        .getContext("2d", { willReadFrequently: true })
    : null;
  if (!ctx) return null;
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
  return [r, g, b, a / 255];
}

/** The plain colour behind an element, or null over a picture or a gradient. */
function colourBehind(el: Element): Rgba | null {
  const layers: Rgba[] = [];
  for (let n: Element | null = el; n; n = n.parentElement) {
    const style = getComputedStyle(n);
    if (style.backgroundImage !== "none") return null;
    const c = painted(style.backgroundColor);
    if (!c) return null;
    if (c[3] > 0) layers.push(c);
    if (c[3] === 1) break;
  }
  return layers.reduceRight<Rgba>(
    (under, c) => {
      const mix = (i: 0 | 1 | 2) =>
        Math.round(c[i] * c[3] + under[i] * (1 - c[3]));
      return [mix(0), mix(1), mix(2), 1];
    },
    [255, 255, 255, 1],
  );
}

function useFormLook(form: RefObject<HTMLFormElement | null>) {
  const [look, setLook] = useState<ReturnType<typeof formLook>>({
    boxes: false,
  });
  useEffect(() => {
    const el = form.current;
    if (!el) return;
    const theme = (name: string) =>
      painted(
        getComputedStyle(document.documentElement)
          .getPropertyValue(name)
          .trim(),
      );
    const wears = (part: Element | null, name: string) =>
      !!part &&
      String(painted(getComputedStyle(part).backgroundColor)) ===
        String(theme(name));
    const measure = (box: boolean, button: boolean) => {
      setLook(
        formLook({
          behind: colourBehind(el),
          text: painted(getComputedStyle(el).color),
          box: box ? theme("--background") : null,
          button: button ? theme("--primary") : null,
        }),
      );
    };
    try {
      const box = wears(
        el.querySelector(
          "textarea,select,input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([tabindex='-1'])",
        ),
        "--background",
      );
      const button = wears(
        el.querySelector("button[type=submit]"),
        "--primary",
      );
      if (!box && !button) return;
      measure(box, button);
      // The visitor switches between light and dark.
      const seen = new MutationObserver(() => measure(box, button));
      seen.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["class", "data-theme", "style"],
      });
      return () => seen.disconnect();
    } catch {
      /* the theme's colours stay */
    }
  }, [form]);
  return look;
}

export default function KleapForm({
  formId,
  title,
  description,
  fields = [],
  submitText,
  successMessage,
  className = "",
  lang: langProp,
  onSent,
}: KleapFormProps) {
  const [lang] = useState(() => resolveFormLang(langProp));
  const t = FORM_STRINGS[lang] || FORM_STRINGS.en;
  const submitLabel = submitText || t.submit;
  const successLabel = successMessage || t.success;
  const [status, setStatus] = useState<"idle" | "sending" | "ok" | "error">(
    "idle",
  );
  const [errorText, setErrorText] = useState<string | null>(null);

  const formRef = useRef<HTMLFormElement>(null);
  const look = useFormLook(formRef);
  const startedAt = useRef<number | null>(null);
  const sending = useRef(false);
  // `defaultValue` is React's own word for it: a cart passed that way was lost.
  const safeFields = (Array.isArray(fields) ? fields : []).map((f) =>
    f.type === "hidden" && f.value === undefined
      ? { ...f, value: (f as { defaultValue?: string }).defaultValue }
      : f,
  );
  const [hiddenValues, setHiddenValues] = useState<Record<string, string>>({});
  useEffect(() => {
    startedAt.current = Date.now();
    // Hidden fields read the page URL, which only exists in the browser.
    const values: Record<string, string> = {};
    for (const f of safeFields) {
      if (f.type !== "hidden") continue;
      const value = resolveHiddenValue(
        f,
        window.location.search,
        document.referrer,
        window.location.hostname,
      );
      // Only what came from the URL is remembered. A fixed `value` stays live:
      // a shop passes its cart here, and it must follow the cart.
      if (value !== (f.value || "")) values[f.name] = value;
    }
    setHiddenValues(values);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (sending.current) return;

    const formEl = e.currentTarget;
    // Honeypot: bots fill hidden fields. Silently "succeed" without submitting.
    const trap = (formEl.elements.namedItem("_kleap_hp") as HTMLInputElement)
      ?.value;
    if (trap) {
      setStatus("ok");
      return;
    }

    // Files: the same limits as the server, checked here so the visitor
    // knows at once instead of after a long upload.
    const picked = Array.from(new FormData(formEl).values()).filter(
      (v): v is File => v instanceof File && (v.size > 0 || !!v.name),
    );
    const total = picked.reduce((n, f) => n + f.size, 0);
    const MB = 1024 * 1024;
    const localError =
      picked.length > 10
        ? t.tooManyFiles
        : picked.some((f) => f.size > 10 * MB) || total > 25 * MB
          ? t.fileTooBig
          : null;
    if (localError) {
      setErrorText(localError);
      setStatus("error");
      return;
    }

    setErrorText(null);
    sending.current = true;
    setStatus("sending");
    try {
      const body = new FormData();
      body.append("app_id", resolveAppId());
      body.append("form_id", formId);
      body.append("form_name", title || formId);
      if (startedAt.current !== null)
        body.append("_kleap_started_at", String(startedAt.current));
      // Newer field types describe themselves so the owner's e-mail shows
      // their label and a readable date / source. Older forms send nothing new.
      const described = safeFields.filter((f) =>
        ["radio", "date", "time", "datetime", "hidden"].includes(f.type),
      );
      if (described.length)
        body.append(
          "_kleap_fields",
          JSON.stringify({
            lang: langProp || resolveSiteLangTag() || lang,
            fields: Object.fromEntries(
              described.map((f) => [
                f.name,
                { label: f.label, type: f.type, param: f.param || f.name },
              ]),
            ),
          }),
        );
      const datetimeNames = new Set(
        safeFields.filter((f) => f.type === "datetime").map((f) => f.name),
      );
      for (const [k, v] of new FormData(formEl).entries()) {
        // "2026-11-12T14:30" reads as "2026-11-12 14:30" in the dashboard,
        // the owner's e-mail and the CSV export.
        if (datetimeNames.has(k) && typeof v === "string") {
          body.append(k, v.replace("T", " "));
          continue;
        }
        // A File must be passed through as a File. `String(file)` yields the
        // literal "[object File]", so the attachment was destroyed in the
        // browser and the site owner saw that string where a CV should be —
        // with no error anywhere. FormData carries File natively; the server
        // decides what it can store.
        body.append(k, v);
      }
      const res = await fetch(FORMS_ENDPOINT, { method: "POST", body });
      if (!res.ok) {
        // The server says why (file too large, refused type, too many…):
        // show it, and keep everything the visitor typed.
        const data = await res.json().catch(() => ({}));
        const code = String((data as any)?.error || "");
        setErrorText(
          code === "file_too_large" || code === "files_too_large"
            ? t.fileTooBig
            : code === "file_type_blocked" || code === "file_type_mismatch"
              ? t.fileType
              : code === "too_many_files"
                ? t.tooManyFiles
                : code === "rate_limited" || res.status === 429
                  ? t.busy
                  : null,
        );
        throw new Error(`HTTP ${res.status}`);
      }
      setStatus("ok");
      formEl.reset();
      onSent?.();
    } catch {
      setStatus("error");
    } finally {
      sending.current = false;
    }
  }

  if (status === "ok") {
    return (
      <div
        className={`rounded-xl border border-green-200 bg-green-50 p-6 text-green-800 ${className}`}
      >
        <p className="font-medium">{successLabel}</p>
      </div>
    );
  }

  return (
    <form
      ref={formRef}
      onSubmit={onSubmit}
      className={`flex max-w-md flex-col gap-4 ${className}`}
    >
      {title && <h3 className="text-xl font-semibold">{title}</h3>}
      {description && (
        <p
          className={
            look.boxes ? "text-sm opacity-75" : "text-sm text-muted-foreground"
          }
        >
          {description}
        </p>
      )}

      {safeFields.map((f) => {
        const id = `kf_${formId}_${f.name}`;
        const base = look.boxes
          ? "rounded-lg border border-current/40 bg-current/5 px-3 py-2 text-inherit outline-none focus:border-current [&>option]:bg-background [&>option]:text-foreground"
          : "rounded-lg border border-border bg-background px-3 py-2 text-foreground outline-none focus:border-primary";
        if (f.type === "hidden") {
          return (
            <HiddenInput
              key={f.name}
              name={f.name}
              value={hiddenValues[f.name] ?? f.value ?? ""}
            />
          );
        }
        if (f.type === "radio") {
          return (
            <fieldset key={f.name} className="flex flex-col gap-1.5">
              <legend className="mb-1.5 text-sm font-medium">
                {f.label}
                {f.required && <span className="text-red-500"> *</span>}
              </legend>
              {(f.options ?? []).map((o, i) => {
                const { value, label } = optionPair(o);
                return (
                  <label
                    key={value}
                    className="flex min-h-11 cursor-pointer items-center gap-2 text-sm sm:min-h-0"
                  >
                    <input
                      type="radio"
                      name={f.name}
                      value={value}
                      required={f.required && i === 0}
                      className="h-4 w-4"
                    />
                    {label}
                  </label>
                );
              })}
            </fieldset>
          );
        }
        return (
          <div key={f.name} className="flex flex-col gap-1.5">
            {/* Inline style on purpose: a page's own `form label{display:grid}`
                 (written for ITS labels) put the asterisk on a second line. */}
            <label
              htmlFor={id}
              className="text-sm font-medium"
              style={{ display: "block" }}
            >
              {f.label}
              {f.required && <span className="text-red-500"> *</span>}
            </label>
            {f.type === "textarea" ? (
              <textarea
                id={id}
                name={f.name}
                required={f.required}
                rows={f.rows ?? 4}
                placeholder={f.placeholder}
                className={base}
              />
            ) : f.type === "select" ? (
              <select
                id={id}
                name={f.name}
                required={f.required}
                className={base}
              >
                <option value="">{f.placeholder || t.select}</option>
                {(f.options ?? []).map((o) => {
                  const value = typeof o === "string" ? o : o.value;
                  const label = typeof o === "string" ? o : o.label;
                  return (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  );
                })}
              </select>
            ) : f.type === "phone" ? (
              <PhoneInput field={f} id={id} className={base} lang={lang} />
            ) : f.type === "date" ||
              f.type === "time" ||
              f.type === "datetime" ? (
              <input
                id={id}
                name={f.name}
                type={f.type === "datetime" ? "datetime-local" : f.type}
                required={f.required}
                min={resolveBound(f.min, f.type)}
                max={resolveBound(f.max, f.type)}
                className={base}
              />
            ) : f.type === "file" ? (
              <input
                id={id}
                name={f.name}
                type="file"
                required={f.required}
                accept={f.accept}
                multiple={f.multiple}
                className={`${base} file:mr-3 file:rounded-md file:border-0 file:bg-muted file:px-3 file:py-1.5 file:text-sm`}
              />
            ) : f.type === "checkbox" ? (
              <input
                id={id}
                name={f.name}
                type="checkbox"
                required={f.required}
                className="h-4 w-4"
              />
            ) : (
              <input
                id={id}
                name={f.name}
                type={f.type || "text"}
                required={f.required}
                placeholder={f.placeholder}
                className={base}
              />
            )}
          </div>
        );
      })}

      {/* Honeypot — hidden from humans, catches bots. */}
      <input
        type="text"
        name="_kleap_hp"
        tabIndex={-1}
        autoComplete="off"
        aria-hidden="true"
        className="absolute left-[-9999px] h-0 w-0 opacity-0"
      />

      <button
        type="submit"
        style={look.button}
        disabled={status === "sending"}
        className="rounded-lg bg-primary px-4 py-2 font-medium text-primary-foreground disabled:opacity-50"
      >
        {status === "sending" ? t.sending : submitLabel}
      </button>

      {status === "error" && (
        <p role="alert" className="text-sm text-red-600">
          {errorText || t.error}
        </p>
      )}
    </form>
  );
}
