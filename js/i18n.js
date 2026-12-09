/* Resume-content labels (not app UI). Any BCP 47 locale works: labels fall back by language subtag,
 * then to English, and every heading can be overridden per resume (meta.polyglotcv.headings). */
(function () {
  'use strict';
  const KEYS = ['summary', 'work', 'volunteer', 'education', 'skills', 'languages', 'projects', 'certificates', 'awards',
    'publications', 'interests', 'references', 'present', 'listening', 'reading', 'spokenInteraction', 'spokenProduction',
    'writing', 'native', 'courses', 'grade', 'page', 'embedded'];
  const L = {
    en: 'Profile|Experience|Volunteering|Education|Skills|Languages|Projects|Certifications|Awards|Publications|Interests|References|Present|Listening|Reading|Spoken interaction|Spoken production|Writing|Native|Courses|Grade|Page|Machine-readable versions embedded in this PDF',
    it: 'Profilo|Esperienza professionale|Volontariato|Istruzione e formazione|Competenze|Lingue|Progetti|Certificazioni|Riconoscimenti|Pubblicazioni|Interessi|Referenze|In corso|Ascolto|Lettura|Interazione orale|Produzione orale|Scrittura|Madrelingua|Corsi|Votazione|Pagina|Versioni leggibili da macchina incluse in questo PDF',
    fr: "Profil|Expérience professionnelle|Bénévolat|Formation|Compétences|Langues|Projets|Certifications|Distinctions|Publications|Centres d'intérêt|Références|Aujourd'hui|Écouter|Lire|Prendre part à une conversation|S'exprimer oralement en continu|Écrire|Langue maternelle|Cours|Mention|Page|Versions lisibles par machine intégrées à ce PDF",
    de: 'Profil|Berufserfahrung|Ehrenamt|Ausbildung|Kenntnisse|Sprachen|Projekte|Zertifikate|Auszeichnungen|Veröffentlichungen|Interessen|Referenzen|heute|Hören|Lesen|An Gesprächen teilnehmen|Zusammenhängendes Sprechen|Schreiben|Muttersprache|Kurse|Note|Seite|Maschinenlesbare Versionen in dieses PDF eingebettet',
    es: 'Perfil|Experiencia profesional|Voluntariado|Formación|Competencias|Idiomas|Proyectos|Certificaciones|Premios|Publicaciones|Intereses|Referencias|Actualidad|Comprensión auditiva|Comprensión de lectura|Interacción oral|Expresión oral|Expresión escrita|Lengua materna|Cursos|Calificación|Página|Versiones legibles por máquina incluidas en este PDF',
    pt: 'Perfil|Experiência profissional|Voluntariado|Formação|Competências|Idiomas|Projetos|Certificações|Distinções|Publicações|Interesses|Referências|Atual|Compreensão oral|Leitura|Interação oral|Produção oral|Escrita|Língua materna|Cursos|Classificação|Página|Versões legíveis por máquina incorporadas neste PDF',
    nl: 'Profiel|Werkervaring|Vrijwilligerswerk|Opleiding|Vaardigheden|Talen|Projecten|Certificaten|Onderscheidingen|Publicaties|Interesses|Referenties|heden|Luisteren|Lezen|Gesprekken voeren|Spreken|Schrijven|Moedertaal|Cursussen|Cijfer|Pagina|Machineleesbare versies ingesloten in deze pdf',
    pl: 'Profil|Doświadczenie zawodowe|Wolontariat|Wykształcenie|Umiejętności|Języki|Projekty|Certyfikaty|Nagrody|Publikacje|Zainteresowania|Referencje|obecnie|Słuchanie|Czytanie|Porozumiewanie się|Samodzielne wypowiadanie się|Pisanie|Język ojczysty|Kursy|Ocena|Strona|Wersje do odczytu maszynowego osadzone w tym pliku PDF',
    sv: 'Profil|Arbetslivserfarenhet|Ideellt arbete|Utbildning|Kompetenser|Språk|Projekt|Certifikat|Utmärkelser|Publikationer|Intressen|Referenser|pågående|Hörförståelse|Läsförståelse|Muntlig interaktion|Muntlig produktion|Skriftlig färdighet|Modersmål|Kurser|Betyg|Sida|Maskinläsbara versioner inbäddade i denna PDF',
    ru: 'Профиль|Опыт работы|Волонтёрство|Образование|Навыки|Языки|Проекты|Сертификаты|Награды|Публикации|Интересы|Рекомендации|по настоящее время|Аудирование|Чтение|Диалог|Монолог|Письмо|Родной язык|Курсы|Оценка|Страница|Машиночитаемые версии встроены в этот PDF',
    uk: 'Профіль|Досвід роботи|Волонтерство|Освіта|Навички|Мови|Проєкти|Сертифікати|Нагороди|Публікації|Інтереси|Рекомендації|дотепер|Аудіювання|Читання|Діалог|Монолог|Письмо|Рідна мова|Курси|Оцінка|Сторінка|Машинозчитувані версії вбудовано в цей PDF',
    el: 'Προφίλ|Επαγγελματική εμπειρία|Εθελοντισμός|Εκπαίδευση|Δεξιότητες|Γλώσσες|Έργα|Πιστοποιήσεις|Διακρίσεις|Δημοσιεύσεις|Ενδιαφέροντα|Συστάσεις|Σήμερα|Κατανόηση προφορικού λόγου|Κατανόηση γραπτού λόγου|Προφορική επικοινωνία|Προφορική παραγωγή|Γραπτή παραγωγή|Μητρική γλώσσα|Μαθήματα|Βαθμός|Σελίδα|Μηχαναγνώσιμες εκδόσεις ενσωματωμένες σε αυτό το PDF',
    tr: "Profil|İş deneyimi|Gönüllü çalışmalar|Eğitim|Yetkinlikler|Diller|Projeler|Sertifikalar|Ödüller|Yayınlar|İlgi alanları|Referanslar|Devam ediyor|Dinleme|Okuma|Karşılıklı konuşma|Sözlü anlatım|Yazma|Ana dil|Dersler|Not|Sayfa|Bu PDF'e gömülü makine tarafından okunabilir sürümler",
    ar: 'نبذة|الخبرة المهنية|العمل التطوعي|التعليم|المهارات|اللغات|المشاريع|الشهادات|الجوائز|المنشورات|الاهتمامات|المراجع|حتى الآن|الاستماع|القراءة|المحادثة|التعبير الشفهي|الكتابة|اللغة الأم|المقررات|التقدير|صفحة|نسخ قابلة للقراءة آليًا مضمنة في ملف PDF هذا',
    he: 'פרופיל|ניסיון תעסוקתי|התנדבות|השכלה|כישורים|שפות|פרויקטים|הסמכות|פרסים|פרסומים|תחומי עניין|ממליצים|היום|הבנת הנשמע|קריאה|שיחה|דיבור|כתיבה|שפת אם|קורסים|ציון|עמוד|גרסאות קריאות למכונה מוטמעות בקובץ PDF זה',
    fa: 'نمایه|سوابق کاری|فعالیت داوطلبانه|تحصیلات|مهارت‌ها|زبان‌ها|پروژه‌ها|گواهی‌نامه‌ها|جوایز|انتشارات|علایق|معرف‌ها|تاکنون|شنیدن|خواندن|مکالمه|گفتار|نوشتن|زبان مادری|دوره‌ها|نمره|صفحه|نسخه‌های ماشین‌خوان در این PDF گنجانده شده است',
    hi: 'प्रोफ़ाइल|कार्य अनुभव|स्वयंसेवा|शिक्षा|कौशल|भाषाएँ|परियोजनाएँ|प्रमाणपत्र|पुरस्कार|प्रकाशन|रुचियाँ|संदर्भ|वर्तमान|सुनना|पढ़ना|वार्तालाप|मौखिक अभिव्यक्ति|लेखन|मातृभाषा|पाठ्यक्रम|ग्रेड|पृष्ठ|इस PDF में मशीन-पठनीय संस्करण सम्मिलित हैं',
    zh: '个人简介|工作经历|志愿经历|教育背景|技能|语言能力|项目经历|证书|荣誉奖项|出版物|兴趣爱好|推荐人|至今|听力|阅读|口语交流|口头表达|写作|母语|课程|成绩|页|本 PDF 内嵌机器可读版本',
    'zh-Hant': '個人簡介|工作經歷|志工經歷|學歷|技能|語言能力|專案經歷|證照|獎項|出版品|興趣|推薦人|至今|聽力|閱讀|口語互動|口語表達|寫作|母語|課程|成績|頁|本 PDF 內嵌機器可讀版本',
    ja: 'プロフィール|職務経歴|ボランティア活動|学歴|スキル|語学|プロジェクト|資格|受賞歴|著作・論文|趣味・関心|推薦者|現在|聞く|読む|やり取り|発表|書く|母語|履修科目|成績|ページ|このPDFには機械可読形式のデータが埋め込まれています',
    ko: '프로필|경력|봉사 활동|학력|기술|언어|프로젝트|자격증|수상 경력|출판물|관심 분야|추천인|현재|듣기|읽기|대화|말하기|쓰기|모국어|이수 과목|성적|페이지|이 PDF에 기계 판독 가능한 버전이 포함되어 있습니다',
  };
  const TABLE = {};
  for (const k of Object.keys(L)) {
    const parts = L[k].split('|');
    TABLE[k] = Object.fromEntries(KEYS.map((key, i) => [key, parts[i]]));
  }

  function baseLabels(locale) {
    let tag = String(locale || 'en');
    try { tag = new Intl.Locale(tag).maximize().toString(); } catch (e) { /* keep raw */ }
    const lang = tag.split('-')[0].toLowerCase();
    if (lang === 'zh' && /Hant/.test(tag)) return TABLE['zh-Hant'];
    return TABLE[lang] || TABLE.en;
  }
  /** Labels for a model: built-in for its locale, overridden by user-provided headings. */
  function labels(model) {
    const s = (model.meta && model.meta.polyglotcv) || {};
    return Object.assign({}, TABLE.en, baseLabels(s.locale), s.headings || {});
  }
  const hasBuiltIn = (locale) => baseLabels(locale) !== TABLE.en || /^en\b/i.test(locale || 'en');
  /** Language of the built-in labels used for `locale` ('en' when they fall back to English). */
  const labelLang = (locale) => Object.keys(TABLE).find((k) => TABLE[k] === baseLabels(locale)) || 'en';

  window.PCV.i18n = { KEYS, TABLE, labels, baseLabels, hasBuiltIn, labelLang };
})();
