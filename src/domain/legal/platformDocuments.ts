import { LegalLanguage } from './impressum';

export interface LegalSection {
  heading: string;
  paragraphs: string[];
}

export interface PlatformDocument {
  version: string;
  isDraft: boolean;
  publishedAt: string; // 'YYYY-MM-DD'
  title: Record<LegalLanguage, string>;
  sections: Record<LegalLanguage, LegalSection[]>;
}

const PLACEHOLDER: Record<LegalLanguage, string> = {
  de: '[Platzhalter – die geprüfte Klausel wird nach der anwaltlichen Prüfung eingefügt.]',
  en: '[Placeholder – the reviewed clause is inserted after the lawyer review.]',
};

const HEADINGS_2026_10_01: Record<LegalLanguage, string[]> = {
  en: [
    'Parties and subject matter',
    'Duration',
    'Nature and purpose of processing',
    'Types of data and data subjects',
    'Instructions',
    'Confidentiality',
    'Security measures',
    'Sub-processors',
    'Assistance',
    'Breach notification',
    'Deletion or return',
    'Audits',
    'International transfers',
    'Card payments (Stripe)',
  ],
  de: [
    'Parteien und Gegenstand',
    'Laufzeit',
    'Art und Zweck der Verarbeitung',
    'Art der Daten und betroffene Personen',
    'Weisungen',
    'Vertraulichkeit',
    'Sicherheitsmaßnahmen',
    'Unterauftragsverarbeiter',
    'Unterstützung',
    'Meldung von Datenschutzverletzungen',
    'Löschung oder Rückgabe',
    'Prüfungen',
    'Internationale Datenübermittlungen',
    'Kartenzahlungen (Stripe)',
  ],
};

// Only the agreed shape (spec §15) for these sections; no other clause wording.
const EXTRA_PARAGRAPHS_2026_10_01: Record<LegalLanguage, Record<number, string>> = {
  en: {
    8: "The restaurant gives the platform a general authorisation to use sub-processors, currently the Microsoft services listed below. The platform gives 30 days' notice of any change, the restaurant may object, and if the objection cannot be resolved either side may terminate the agreement.",
    10: 'The platform notifies the restaurant without undue delay after becoming aware of a personal data breach.',
    13: 'The data is hosted in the EU. Where a transfer outside the EU or EEA is unavoidable, the EU Standard Contractual Clauses are incorporated.',
    14: 'Stripe is an independent controller for card and PayPal payment data. It is not a sub-processor of the platform.',
  },
  de: {
    8: 'Das Restaurant erteilt der Plattform eine allgemeine Genehmigung zum Einsatz von Unterauftragsverarbeitern, derzeit die unten aufgeführten Microsoft-Dienste. Die Plattform kündigt jede Änderung 30 Tage vorher an, das Restaurant kann widersprechen, und wenn der Widerspruch nicht gelöst werden kann, kann jede Seite den Vertrag kündigen.',
    10: 'Die Plattform informiert das Restaurant unverzüglich, nachdem ihr eine Verletzung des Schutzes personenbezogener Daten bekannt geworden ist.',
    13: 'Die Daten werden in der EU gehostet. Ist eine Übermittlung außerhalb der EU oder des EWR unvermeidbar, gelten die EU-Standardvertragsklauseln.',
    14: 'Stripe ist für Karten- und PayPal-Zahlungsdaten ein eigenständiger Verantwortlicher. Stripe ist kein Unterauftragsverarbeiter der Plattform.',
  },
};

function buildSections(
  lang: LegalLanguage,
  headings: Record<LegalLanguage, string[]>,
  extras: Record<LegalLanguage, Record<number, string>>,
): LegalSection[] {
  return headings[lang].map((heading, idx) => {
    const n = idx + 1;
    const extra = extras[lang][n];
    return { heading, paragraphs: extra ? [PLACEHOLDER[lang], extra] : [PLACEHOLDER[lang]] };
  });
}

// Version 2026-10-13: only clause 14 differs. Each version keeps its own frozen constants.
const HEADINGS_2026_10_13: Record<LegalLanguage, string[]> = {
  en: HEADINGS_2026_10_01.en.map((h, i) => (i === 13 ? 'Payments (Stripe)' : h)),
  de: HEADINGS_2026_10_01.de.map((h, i) => (i === 13 ? 'Zahlungen (Stripe)' : h)),
};

const EXTRA_PARAGRAPHS_2026_10_13: Record<LegalLanguage, Record<number, string>> = {
  en: {
    ...EXTRA_PARAGRAPHS_2026_10_01.en,
    14: "Stripe is an independent controller for the payment data of diners who pay by card, Apple Pay or Google Pay. It is not a sub-processor of the platform. Card and payment details go directly from the diner's browser to Stripe and do not pass through the platform.",
  },
  de: {
    ...EXTRA_PARAGRAPHS_2026_10_01.de,
    14: 'Stripe ist für die Zahlungsdaten der Gäste, die per Karte, Apple Pay oder Google Pay bezahlen, ein eigenständiger Verantwortlicher. Stripe ist kein Unterauftragsverarbeiter der Plattform. Karten- und Zahlungsdaten gehen direkt vom Browser des Gastes an Stripe und laufen nicht über die Plattform.',
  },
};

const DPA_2026_10_01_DRAFT: PlatformDocument = {
  version: '2026-10-01-draft',
  isDraft: true,
  publishedAt: '2026-10-01',
  title: { de: 'Auftragsverarbeitungsvertrag (ENTWURF)', en: 'Data processing agreement (DRAFT)' },
  sections: {
    de: buildSections('de', HEADINGS_2026_10_01, EXTRA_PARAGRAPHS_2026_10_01),
    en: buildSections('en', HEADINGS_2026_10_01, EXTRA_PARAGRAPHS_2026_10_01),
  },
};

const DPA_2026_10_13_DRAFT: PlatformDocument = {
  version: '2026-10-13-draft',
  isDraft: true,
  publishedAt: '2026-10-13',
  title: DPA_2026_10_01_DRAFT.title,
  sections: {
    de: buildSections('de', HEADINGS_2026_10_13, EXTRA_PARAGRAPHS_2026_10_13),
    en: buildSections('en', HEADINGS_2026_10_13, EXTRA_PARAGRAPHS_2026_10_13),
  },
};

/** Real (lawyer-pending) text, published 2026-11-30 by Manish ahead of formal lawyer sign-off. */
const DPA_2026_11_30: PlatformDocument = {
  version: '2026-11-30',
  isDraft: false,
  publishedAt: '2026-11-30',
  title: { de: 'Auftragsverarbeitungsvertrag', en: 'Data processing agreement' },
  sections: {
    "de": [
      {
        "heading": "Parteien und Gegenstand",
        "paragraphs": [
          "Dieser Vertrag nach Art. 28 DSGVO wird geschlossen zwischen dem Restaurant, das ihn annimmt („Restaurant“, Verantwortlicher), wie in seinem Impressum und im Nachweis der Annahme bezeichnet, und Fair Australia Pty Ltd, 57 Macfarlane Burnet Avenue, Macgregor ACT 2615, Australien, handelnd als Fair Technology („Plattform“, Auftragsverarbeiter).",
          "Er gilt für alle personenbezogenen Daten, die die Plattform beim Bereitstellen der Bestellsoftware für das Restaurant verarbeitet. Widerspricht er in Datenschutzfragen den Plattform-AGB, geht dieser Vertrag vor."
        ]
      },
      {
        "heading": "Laufzeit",
        "paragraphs": [
          "Der Vertrag beginnt mit der Annahme durch das Restaurant und gilt, solange die Plattform personenbezogene Daten für das Restaurant verarbeitet, einschließlich der Fristen unter „Löschung oder Rückgabe“."
        ]
      },
      {
        "heading": "Art und Zweck der Verarbeitung",
        "paragraphs": [
          "Die Plattform erhebt, speichert, zeigt an, übermittelt, anonymisiert und löscht Daten, um: die Speisekarte anzuzeigen; Bestellungen entgegenzunehmen, anzunehmen, abzulehnen, zuzubereiten und zu übergeben oder zu liefern; Bestell-E-Mails zu versenden; Zahlungen über Stripe zu reservieren, einzuziehen und zu erstatten; Belege und Rechnungen zu erstellen und aufzubewahren; Rabatte und Treuegutscheine anzuwenden; Mitarbeiterzugänge zu verwalten; ein Aktivitätsprotokoll zu führen; Auswertungen, Datenexport und Löschung bereitzustellen; den Dienst abzusichern und Support zu leisten."
        ]
      },
      {
        "heading": "Art der Daten und betroffene Personen",
        "paragraphs": [
          "Gäste: Name, E-Mail-Adresse, Telefonnummer, Inhalt und Beträge der Bestellung, Zahlungsart und -status, optionale Küchenhinweise, Rechnungsadresse, Lieferadresse, Tischnummer, Rabatt- oder Gutscheincodes und, wenn das Restaurant Treuegutscheine anbietet, die Zahl angenommener Bestellungen je E-Mail-Adresse.",
          "Mitarbeitende des Restaurants: Name, Benutzername, Passwort (nur als Hash gespeichert), Rolle und Handlungen im Aktivitätsprotokoll.",
          "Technische Daten: Protokolldaten zu Anfragen an den Dienst, etwa Zeitpunkt, aufgerufene Adresse und Fehler.",
          "Besondere Kategorien nach Art. 9 DSGVO sollen nicht verarbeitet werden. Das Restaurant darf Gäste nicht um Gesundheitsangaben bitten.",
          "Karten- und sonstige Zahlungsdaten gehen direkt an Stripe und werden von der Plattform nicht verarbeitet."
        ]
      },
      {
        "heading": "Weisungen",
        "paragraphs": [
          "Die Plattform verarbeitet die Daten nur auf dokumentierte Weisung des Restaurants, auch in Bezug auf Übermittlungen in Drittländer, sofern nicht Unions- oder mitgliedstaatliches Recht etwas anderes verlangt; dann informiert sie das Restaurant vorher, soweit das Recht dies nicht verbietet. Weisungen sind dieser Vertrag, die Plattform-AGB sowie die Einstellungen und Handlungen des Restaurants in der Software. Weitere Weisungen können in Textform erteilt werden.",
          "Die Plattform informiert das Restaurant unverzüglich, wenn sie eine Weisung für datenschutzwidrig hält, und darf deren Ausführung aussetzen, bis sie bestätigt oder geändert wird."
        ]
      },
      {
        "heading": "Vertraulichkeit",
        "paragraphs": [
          "Die Plattform stellt sicher, dass alle zur Verarbeitung befugten Personen vertraglich oder gesetzlich zur Vertraulichkeit verpflichtet sind und nur soweit erforderlich Zugriff haben."
        ]
      },
      {
        "heading": "Sicherheitsmaßnahmen",
        "paragraphs": [
          "Die Plattform unterhält geeignete technische und organisatorische Maßnahmen nach Art. 32 DSGVO, darunter: Verschlüsselung bei der Übertragung (TLS 1.2 oder höher) und im Ruhezustand; Trennung der Daten der Restaurants, sodass Inhaber nur ihre eigenen Restaurants erreichen; rollenbasierte Zugriffe für Mitarbeitende; Zugriff des Plattformbetreibers nur für befugte Administratoren, die zu Betrieb und Support Bestelldaten einschließlich der Namen der Gäste sehen können; Speicherung von Passwörtern nur als Hash; ein Protokoll der Änderungen an rechtlichen Einstellungen, der Exporte und Löschungen; Sicherungen, die eine Wiederherstellung auf einen früheren Zeitpunkt ermöglichen; tägliche Archivierung von Bestellungen und Rechnungen.",
          "Die Plattform darf die Maßnahmen ändern, wenn das Schutzniveau nicht sinkt."
        ]
      },
      {
        "heading": "Unterauftragsverarbeiter",
        "paragraphs": [
          "Das Restaurant erteilt der Plattform eine allgemeine Genehmigung zum Einsatz von Unterauftragsverarbeitern, derzeit Microsoft Ireland Operations Ltd. für: Microsoft Azure (Hosting, Datenbank, Dateispeicher, Protokollierung und Live-Aktualisierung), Microsoft Entra External ID (Anmeldung der Restaurantinhaber) und Azure Communication Services (Bestell-E-Mails). Die Daten werden in der Europäischen Union gehostet.",
          "Die Plattform kündigt jede beabsichtigte Hinzuziehung oder Ersetzung 30 Tage vorher an. Das Restaurant kann innerhalb dieser Frist widersprechen; lässt sich der Widerspruch nicht lösen, kann jede Seite den Vertrag kündigen.",
          "Die Plattform erlegt jedem Unterauftragsverarbeiter Datenschutzpflichten auf, die denen dieses Vertrags entsprechen, und haftet dem Restaurant für deren Erfüllung."
        ]
      },
      {
        "heading": "Unterstützung",
        "paragraphs": [
          "Unter Berücksichtigung der Art der Verarbeitung unterstützt die Plattform das Restaurant bei Anfragen betroffener Personen (Auskunft, Berichtigung, Löschung, Einschränkung, Übertragbarkeit, Widerspruch), insbesondere durch die Export- und Löschfunktionen. Wendet sich eine Person direkt an die Plattform, leitet diese die Anfrage unverzüglich an das Restaurant weiter und beantwortet sie nur auf Weisung.",
          "Die Plattform unterstützt das Restaurant außerdem mit den ihr vorliegenden Informationen bei den Pflichten aus Art. 32 bis 36 DSGVO (Sicherheit, Meldung von Verletzungen, Folgenabschätzung, vorherige Konsultation)."
        ]
      },
      {
        "heading": "Meldung von Datenschutzverletzungen",
        "paragraphs": [
          "Die Plattform informiert das Restaurant unverzüglich, nachdem ihr eine Verletzung des Schutzes personenbezogener Daten bekannt geworden ist. Die Meldung beschreibt, soweit bekannt, den Vorfall, die betroffenen Daten und Personen, die wahrscheinlichen Folgen, die ergriffenen Maßnahmen und eine Anlaufstelle. Noch fehlende Angaben folgen unverzüglich. Die Plattform dokumentiert jeden Vorfall."
        ]
      },
      {
        "heading": "Löschung oder Rückgabe",
        "paragraphs": [
          "Das Restaurant kann seine Bestell- und Kundendaten jederzeit exportieren, solange sein Restaurant in der Software besteht. Nach Schließung des Restaurants werden die Daten 90 Tage aufbewahrt; in dieser Zeit können sie auf Anfrage wiederhergestellt oder exportiert werden. Danach werden Bestellseite, Speisekarte, Bilder und Mitarbeiterzugänge gelöscht und Bestelldaten anonymisiert, soweit nicht Unions- oder mitgliedstaatliches Recht die Speicherung verlangt; Rechnungsdaten werden acht Jahre aufbewahrt.",
          "Lieferadressen werden 180 Tage nach der Bestellung entfernt. Daten in Sicherungen werden im normalen Sicherungszyklus überschrieben."
        ]
      },
      {
        "heading": "Prüfungen",
        "paragraphs": [
          "Die Plattform stellt alle Informationen zum Nachweis der Pflichten aus Art. 28 DSGVO bereit und ermöglicht Überprüfungen, einschließlich Inspektionen, durch das Restaurant oder einen von ihm beauftragten Prüfer und trägt dazu bei. Das Restaurant berücksichtigt zunächst schriftliche Auskünfte und vorhandene Zertifikate oder Berichte. Inspektionen erfolgen nach angemessener Ankündigung, in der Regel höchstens einmal jährlich, außer bei einer Datenschutzverletzung oder auf Verlangen einer Behörde, ohne den Betrieb zu stören oder Daten anderer Kunden offenzulegen. Jede Seite trägt ihre Kosten selbst."
        ]
      },
      {
        "heading": "Internationale Datenübermittlungen",
        "paragraphs": [
          "Die Daten werden in der Europäischen Union gehostet. Die Plattform hat ihren Sitz in Australien, für das kein Angemessenheitsbeschluss besteht, und kann zu Betrieb und Support von dort auf die Daten zugreifen. Für diese Übermittlung werden die Standardvertragsklauseln im Anhang des Durchführungsbeschlusses (EU) 2021/914 der Kommission, Modul 2 (Verantwortlicher an Auftragsverarbeiter), in diesen Vertrag einbezogen: Das Restaurant ist Datenexporteur, die Plattform Datenimporteur; Klausel 7 (Kopplungsklausel) gilt; Klausel 9 Buchstabe a Option 2 (allgemeine Genehmigung, 30 Tage Ankündigung); die fakultative Ergänzung in Klausel 11 Buchstabe a gilt nicht; die Aufsichtsbehörde bestimmt sich nach Klausel 13; Klauseln 17 und 18: deutsches Recht und deutsche Gerichte.",
          "Anhang I (Parteien, betroffene Personen, Daten, Zwecke, Dauer) ergibt sich aus den Abschnitten oben, Anhang II aus „Sicherheitsmaßnahmen“, Anhang III aus „Unterauftragsverarbeiter“. Widersprechen die Klauseln diesem Vertrag, gehen die Klauseln vor. Andere Übermittlungen in Drittländer erfolgen nur, wenn die Art. 44 bis 49 DSGVO erfüllt sind."
        ]
      },
      {
        "heading": "Zahlungen (Stripe)",
        "paragraphs": [
          "Stripe ist für die Zahlungsdaten der Gäste, die per Karte, Apple Pay oder Google Pay bezahlen, ein eigenständiger Verantwortlicher. Stripe ist kein Unterauftragsverarbeiter der Plattform. Karten- und Zahlungsdaten gehen direkt vom Browser des Gastes an Stripe und laufen nicht über die Plattform."
        ]
      }
    ],
    "en": [
      {
        "heading": "Parties and subject matter",
        "paragraphs": [
          "This agreement under Art. 28 GDPR is between the restaurant that accepts it (the \"Restaurant\", controller), as named in its legal notice (Impressum) and in the record of acceptance, and Fair Australia Pty Ltd, 57 Macfarlane Burnet Avenue, Macgregor ACT 2615, Australia, trading as Fair Technology (the \"Platform\", processor).",
          "It covers all personal data the Platform processes for the Restaurant when providing the online ordering software. If it conflicts with the platform terms and conditions on data protection, this agreement prevails."
        ]
      },
      {
        "heading": "Duration",
        "paragraphs": [
          "This agreement starts when the Restaurant accepts it and lasts as long as the Platform processes personal data for the Restaurant, including the retention periods under \"Deletion or return\"."
        ]
      },
      {
        "heading": "Nature and purpose of processing",
        "paragraphs": [
          "The Platform collects, stores, displays, transmits, anonymises and deletes data in order to: show the menu; take, accept, decline, prepare and hand over or deliver orders; send order emails; reserve, charge and refund payments through Stripe; issue and keep receipts and invoices; apply discounts and loyalty vouchers; manage staff logins; keep an activity history; provide reports, data export and erasure; keep the service secure and give support."
        ]
      },
      {
        "heading": "Types of data and data subjects",
        "paragraphs": [
          "Diners: name, email address, phone number, order contents and amounts, payment method and status, optional kitchen notes, billing address, delivery address, table number, discount or voucher codes, and the number of accepted orders per email address where the Restaurant offers loyalty vouchers.",
          "Staff of the Restaurant: name, user name, password (stored only as a hash), role and actions in the activity history.",
          "Technical data: log data about requests to the service, such as time, address of the request and errors.",
          "Special categories of data under Art. 9 GDPR are not intended to be processed. The Restaurant must not ask diners to enter health information.",
          "Card and other payment details go directly to Stripe and are not processed by the Platform."
        ]
      },
      {
        "heading": "Instructions",
        "paragraphs": [
          "The Platform processes the data only on the Restaurant's documented instructions, including as regards transfers to third countries, unless Union or Member State law requires otherwise; in that case it informs the Restaurant first unless the law forbids this. This agreement, the platform terms, and the Restaurant's settings and actions in the software are such instructions. Further instructions may be given in text form.",
          "The Platform tells the Restaurant without delay if it considers that an instruction infringes data protection law, and may suspend that instruction until it is confirmed or changed."
        ]
      },
      {
        "heading": "Confidentiality",
        "paragraphs": [
          "The Platform ensures that everyone it authorises to process the data is bound to confidentiality, by contract or by law, and has access only as far as needed."
        ]
      },
      {
        "heading": "Security measures",
        "paragraphs": [
          "The Platform maintains appropriate technical and organisational measures under Art. 32 GDPR, including: encryption in transit (TLS 1.2 or higher) and at rest; separation of restaurants' data, so that owners reach only their own restaurants; role-based access for staff; platform operator access limited to authorised administrators, who can see order data including diner names for operation and support; passwords stored only as hashes; an activity history of changes to legal settings, exports and erasures; backups that allow restoration to an earlier point in time; and daily archiving of orders and invoices.",
          "The Platform may change these measures if the level of protection is not reduced."
        ]
      },
      {
        "heading": "Sub-processors",
        "paragraphs": [
          "The Restaurant gives the Platform a general authorisation to use sub-processors, currently Microsoft Ireland Operations Ltd. for: Microsoft Azure (hosting, database, file storage, logging and live updates), Microsoft Entra External ID (sign-in for restaurant owners) and Azure Communication Services (order emails). Data is hosted in the European Union.",
          "The Platform gives 30 days' notice of any intended addition or replacement. The Restaurant may object within that time; if the objection cannot be resolved, either side may terminate the agreement.",
          "The Platform imposes on each sub-processor data protection obligations equivalent to those in this agreement and remains liable to the Restaurant for the sub-processor's performance."
        ]
      },
      {
        "heading": "Assistance",
        "paragraphs": [
          "Taking into account the nature of the processing, the Platform helps the Restaurant answer requests from data subjects (access, correction, erasure, restriction, portability, objection), in particular through the export and erasure functions. If a data subject contacts the Platform directly, the Platform passes the request to the Restaurant without undue delay and does not answer it itself unless instructed.",
          "The Platform also assists the Restaurant, with the information available to it, in meeting its obligations under Art. 32 to 36 GDPR (security, breach notification, impact assessment and prior consultation)."
        ]
      },
      {
        "heading": "Breach notification",
        "paragraphs": [
          "The Platform notifies the Restaurant without undue delay after becoming aware of a personal data breach. The notice describes, as far as known, what happened, the data and people affected, the likely consequences, the measures taken and a contact point. Information not yet known follows without undue delay. The Platform records every incident."
        ]
      },
      {
        "heading": "Deletion or return",
        "paragraphs": [
          "The Restaurant can export its orders and customer data at any time while its restaurant exists in the software. After the restaurant is closed, the data is kept for 90 days, during which it can be restored or exported on request. After that, the storefront, menu, images and staff logins are deleted and order records are anonymised, except where Union or Member State law requires storage; invoice records are kept for eight years.",
          "Delivery addresses are removed 180 days after the order. Data in backups is overwritten in the normal backup cycle."
        ]
      },
      {
        "heading": "Audits",
        "paragraphs": [
          "The Platform makes available all information needed to show that it meets Art. 28 GDPR and allows for and contributes to audits, including inspections, by the Restaurant or an auditor it appoints. The Restaurant first considers written information and existing certifications or reports. Inspections take place with reasonable notice, normally at most once a year unless there is a breach or an authority requires it, without disturbing operations or exposing other customers' data. Each side bears its own costs."
        ]
      },
      {
        "heading": "International transfers",
        "paragraphs": [
          "Data is hosted in the European Union. The Platform is established in Australia, for which there is no adequacy decision, and may access the data from there to operate and support the service. For this transfer the standard contractual clauses in the Annex to Commission Implementing Decision (EU) 2021/914, Module Two (controller to processor), are incorporated into this agreement, with: the Restaurant as data exporter and the Platform as data importer; Clause 7 (docking) applies; Clause 9(a) option 2 (general authorisation, 30 days' notice); the optional wording in Clause 11(a) does not apply; the supervisory authority is determined under Clause 13; Clauses 17 and 18: German law and the courts of Germany.",
          "Annex I (parties, data subjects, data, purposes, duration) is given by the sections above; Annex II by \"Security measures\"; Annex III by \"Sub-processors\". Where these clauses conflict with this agreement, the clauses prevail. Any other transfer to a third country takes place only if Art. 44 to 49 GDPR are met."
        ]
      },
      {
        "heading": "Payments (Stripe)",
        "paragraphs": [
          "Stripe is an independent controller for the payment data of diners who pay by card, Apple Pay or Google Pay. It is not a sub-processor of the Platform. Card and payment details go directly from the diner's browser to Stripe and do not pass through the Platform."
        ]
      }
    ]
  },
};

/** Append a new version; never edit a published one. */
export const DPA_VERSIONS: readonly PlatformDocument[] = [DPA_2026_10_01_DRAFT, DPA_2026_10_13_DRAFT, DPA_2026_11_30];
export const CURRENT_DPA: PlatformDocument = DPA_VERSIONS[DPA_VERSIONS.length - 1];

export const DPA_CHANGED_ERROR =
  'The data processing agreement has changed — reload and accept the current version';

export interface SubProcessor {
  id: 'azure' | 'entra' | 'acs';
  name: string;
  purpose: Record<LegalLanguage, string>;
  location: Record<LegalLanguage, string>;
}

export const SUB_PROCESSORS: readonly SubProcessor[] = [
  {
    id: 'azure',
    name: 'Microsoft Ireland Operations Ltd. — Microsoft Azure',
    purpose: { de: 'Hosting, Datenbank und Dateispeicher', en: 'Hosting, database and file storage' },
    location: { de: 'EU', en: 'EU' },
  },
  {
    id: 'entra',
    name: 'Microsoft Ireland Operations Ltd. — Microsoft Entra External ID',
    purpose: { de: 'Anmeldung der Restaurantbetreiber', en: 'Sign-in for restaurant owners' },
    location: { de: 'EU', en: 'EU' },
  },
  {
    id: 'acs',
    name: 'Microsoft Ireland Operations Ltd. — Azure Communication Services',
    purpose: { de: 'Versand von Bestell-E-Mails', en: 'Sending order emails' },
    location: { de: 'EU', en: 'EU' },
  },
];

export const STRIPE_PRIVACY_URL: Record<LegalLanguage, string> = {
  de: 'https://stripe.com/de/privacy',
  en: 'https://stripe.com/privacy',
};
