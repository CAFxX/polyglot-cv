/* Code tables needed by some standards. Nothing here constrains input: unknown values pass through as free text. */
(function () {
  'use strict';
  // ISO 639-1 → ISO 639-2/T (EU vocabularies use the terminology codes). Anything else is emitted as free text.
  const L2T = ('aa:aar ab:abk af:afr ak:aka am:amh an:arg ar:ara as:asm av:ava ay:aym az:aze ba:bak be:bel bg:bul bi:bis bm:bam bn:ben bo:bod br:bre bs:bos ' +
    'ca:cat ce:che ch:cha co:cos cr:cre cs:ces cu:chu cv:chv cy:cym da:dan de:deu dv:div dz:dzo ee:ewe el:ell en:eng eo:epo es:spa et:est eu:eus ' +
    'fa:fas ff:ful fi:fin fj:fij fo:fao fr:fra fy:fry ga:gle gd:gla gl:glg gn:grn gu:guj gv:glv ha:hau he:heb hi:hin ho:hmo hr:hrv ht:hat hu:hun ' +
    'hy:hye hz:her ia:ina id:ind ie:ile ig:ibo ii:iii ik:ipk io:ido is:isl it:ita iu:iku ja:jpn jv:jav ka:kat kg:kon ki:kik kj:kua kk:kaz kl:kal ' +
    'km:khm kn:kan ko:kor kr:kau ks:kas ku:kur kv:kom kw:cor ky:kir la:lat lb:ltz lg:lug li:lim ln:lin lo:lao lt:lit lu:lub lv:lav mg:mlg mh:mah ' +
    'mi:mri mk:mkd ml:mal mn:mon mr:mar ms:msa mt:mlt my:mya na:nau nb:nob nd:nde ne:nep ng:ndo nl:nld nn:nno no:nor nr:nbl nv:nav ny:nya oc:oci ' +
    'oj:oji om:orm or:ori os:oss pa:pan pi:pli pl:pol ps:pus pt:por qu:que rm:roh rn:run ro:ron ru:rus rw:kin sa:san sc:srd sd:snd se:sme sg:sag ' +
    'si:sin sk:slk sl:slv sm:smo sn:sna so:som sq:sqi sr:srp ss:ssw st:sot su:sun sv:swe sw:swa ta:tam te:tel tg:tgk th:tha ti:tir tk:tuk tl:tgl ' +
    'tn:tsn to:ton tr:tur ts:tso tt:tat tw:twi ty:tah ug:uig uk:ukr ur:urd uz:uzb ve:ven vi:vie vo:vol wa:wln wo:wol xh:xho yi:yid yo:yor za:zha zh:zho zu:zul')
    .split(' ').reduce((o, p) => { const [a, b] = p.split(':'); o[a] = b; return o; }, {});
  const T2L = Object.fromEntries(Object.entries(L2T).map(([a, b]) => [b, a]));
  // 639-2/B variants that may appear in imported files
  Object.assign(T2L, { alb: 'sq', arm: 'hy', baq: 'eu', bur: 'my', chi: 'zh', cze: 'cs', dut: 'nl', fre: 'fr', geo: 'ka', ger: 'de', gre: 'el', ice: 'is', mac: 'mk', mao: 'mi', may: 'ms', per: 'fa', rum: 'ro', slo: 'sk', tib: 'bo', wel: 'cy' });

  function toIso6392(code) {
    if (!code) return '';
    const base = String(code).toLowerCase().split(/[-_]/)[0];
    if (base.length === 3) return base; // already a 3-letter (639-2/3) code
    return L2T[base] || '';
  }
  function fromIso6392(code) {
    const c = String(code || '').toLowerCase();
    return T2L[c] || c;
  }

  // ITU-T E.164 country calling codes (prefix-free set), used only to split "+CC rest" for Europass.
  const CC = new Set(('1 7 20 27 30 31 32 33 34 36 39 40 41 43 44 45 46 47 48 49 51 52 53 54 55 56 57 58 60 61 62 63 64 65 66 81 82 84 86 90 91 92 93 94 95 98 ' +
    '211 212 213 216 218 220 221 222 223 224 225 226 227 228 229 230 231 232 233 234 235 236 237 238 239 240 241 242 243 244 245 246 247 248 249 250 251 252 253 254 ' +
    '255 256 257 258 260 261 262 263 264 265 266 267 268 269 290 291 297 298 299 350 351 352 353 354 355 356 357 358 359 370 371 372 373 374 375 376 377 378 379 380 381 ' +
    '382 383 385 386 387 389 420 421 423 500 501 502 503 504 505 506 507 508 509 590 591 592 593 594 595 596 597 598 599 670 672 673 674 675 676 677 678 679 680 681 682 ' +
    '683 685 686 687 688 689 690 691 692 800 808 850 852 853 855 856 870 878 880 881 882 883 886 888 960 961 962 963 964 965 966 967 968 970 971 972 973 974 975 976 977 ' +
    '979 992 993 994 995 996 998').split(' '));
  /** "+44 7700 900123" → { cc: '44', number: '7700900123' }; null when not in international form. */
  const regionOf = (locale) => { try { return new Intl.Locale(locale).maximize().region; } catch (e) { return undefined; } };
  /** Split a phone number into country calling code + national significant number, as Europass and HR Open need.
   *  Numbers written in national form ("07700 900123", "(020) 7946 0018") are interpreted for the person's country
   *  (location), else the region of the resume locale, using libphonenumber metadata (trunk prefixes, lengths).
   *  Returns null when the number cannot be placed with confidence. */
  function splitPhone(p, opts = {}) {
    const raw = String(p || '').trim();
    if (!raw) return null;
    const s = raw.replace(/^00(?=[1-9])/, '+');
    const lib = window.libphonenumber;
    if (lib) {
      const regions = s.startsWith('+') ? [undefined]
        : [opts.country, regionOf(opts.locale)].filter((c) => /^[A-Za-z]{2}$/.test(c || '')).map((c) => c.toUpperCase());
      for (const region of [...new Set(regions)]) {
        try {
          const n = lib.parsePhoneNumberFromString(s, region);
          if (n && n.isPossible()) return { cc: n.countryCallingCode, number: n.nationalNumber, ext: n.ext || '', international: n.formatInternational(), assumed: region || '' };
        } catch (e) { /* try the next region */ }
      }
    }
    if (!s.startsWith('+')) return null;
    const digits = s.replace(/[^\d]/g, '');
    for (let n = 1; n <= 3; n++) if (CC.has(digits.slice(0, n))) return { cc: digits.slice(0, n), number: digits.slice(n), ext: '', international: '+' + digits.slice(0, n) + ' ' + digits.slice(n), assumed: '' };
    return null;
  }
  /** Readable international form from calling code + national number (used on import). */
  function joinPhone(cc, number) {
    const s = '+' + String(cc || '').replace(/\D/g, '') + String(number || '').replace(/[^\d]/g, '');
    try { const n = window.libphonenumber && window.libphonenumber.parsePhoneNumberFromString(s); if (n) return n.formatInternational(); } catch (e) { /* plain */ }
    return '+' + cc + ' ' + number;
  }

  const CEFR = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
  const CEFR_DIMS = [
    ['listening', 'CEF-Understanding-Listening'], ['reading', 'CEF-Understanding-Reading'],
    ['spokenInteraction', 'CEF-Speaking-Interaction'], ['spokenProduction', 'CEF-Speaking-Production'],
    ['writing', 'CEF-Writing-Production'],
  ];

  /** Language tags the form suggests (their names come from Intl.DisplayNames): ISO 639-1, plus a few common tags
   * without a two-letter code and written variants people name separately. Anything else is typed as free text. */
  const LANGUAGES = Object.keys(L2T).concat(['yue', 'fil', 'haw', 'ase', 'bfi', 'zh-Hans', 'zh-Hant', 'pt-BR', 'pt-PT', 'es-419', 'fr-CA', 'en-GB', 'en-US']);

  window.PCV.codes = { toIso6392, fromIso6392, splitPhone, joinPhone, regionOf, LANGUAGES, CEFR, CEFR_DIMS };
})();
