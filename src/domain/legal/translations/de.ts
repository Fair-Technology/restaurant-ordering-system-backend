import type { PrivacyNoticeTexts } from './types';

export const de: PrivacyNoticeTexts = {
  controllerHeading: 'Verantwortlicher',
  controllerParagraphs: (i, address) => [
    `${i.legalName}, ${address}.`,
    `Telefon: ${i.phone}. E-Mail: ${i.email}.`,
    'Das Restaurant ist für die Daten der Gäste verantwortlich, die über diese Bestellseite erhoben werden.',
  ],
  dataHeading: 'Welche Daten wir verarbeiten und warum',
  dataParagraphs: [
    'Wir verarbeiten Name, E-Mail-Adresse, Telefonnummer, den Inhalt der Bestellung, optional Hinweise für die Küche und – wenn angegeben oder bei Bestellungen über 250 € erforderlich – Ihre Rechnungsadresse. Rechnungen mit Name und Adresse bewahrt das Restaurant acht Jahre auf. Bei Lieferbestellungen zusätzlich Ihre Lieferadresse; alle Mitarbeitenden des Restaurants, die Bestellungen bearbeiten, sehen sie und Ihre Telefonnummer, damit geliefert werden kann. Die Lieferadresse steht nicht auf der Rechnung.',
    'Das geschieht, um die Bestellung anzunehmen, zuzubereiten und zu übergeben und um Sie dazu zu kontaktieren (Art. 6 Abs. 1 lit. b DSGVO).',
    'Bitte geben Sie in den Hinweisen keine Gesundheitsdaten ein.',
    'Wenn Sie einen Rabatt- oder Gutscheincode einlösen, speichern wir ihn mit der Bestellung. Bietet das Restaurant Treuegutscheine an, zählen wir Ihre angenommenen Bestellungen anhand Ihrer E-Mail-Adresse. Einen Gutschein per E-Mail senden wir nur, wenn Sie das bei der Bestellung ankreuzen (Art. 6 Abs. 1 lit. a DSGVO); ohne Häkchen bei der nächsten Bestellung kommt keiner.',
  ],
  processorHeading: 'Auftragsverarbeiter',
  processorParagraphs: (identity) => [
    `${identity.operator.legalName}, ${identity.operator.address}, betreibt die Bestellsoftware für das Restaurant.`,
    'Das geschieht als Auftragsverarbeiter nach Art. 28 DSGVO und nur auf Weisung des Restaurants. Die Daten werden in der EU gespeichert.',
  ],
  subProcessorsHeading: 'Unterauftragsverarbeiter',
  paymentHeading: 'Zahlung',
  paymentParagraphs: (stripePrivacyUrl) => [
    'Sie bezahlen online per Karte, Apple Pay oder Google Pay. Die Zahlung wickelt Stripe ab. Ihre vollständigen Karten- und Zahlungsdaten gehen direkt von Ihrem Browser an Stripe und laufen nicht über die Bestellsoftware.',
    'Stripe verarbeitet diese Zahlungsdaten als eigenständiger Verantwortlicher.',
    'Ihre Zahlungsdaten werden nicht für spätere Bestellungen gespeichert, und es wird kein Kundenkonto bei Stripe angelegt.',
    'Für die Zahlung lädt diese Seite erst im Zahlungsschritt das Programm Stripe.js von den Servern von Stripe. Stripe.js übermittelt dabei Angaben zu Ihrem Gerät, Ihrem Browser und Ihrer Nutzung der Seite an Stripe, damit Stripe Betrug erkennen kann.',
    `Die Datenschutzhinweise von Stripe finden Sie unter ${stripePrivacyUrl}.`,
  ],
  storageHeading: 'Speicherung auf Ihrem Gerät',
  storageParagraphs: [
    'Ihren Warenkorb speichern wir im lokalen Speicher Ihres Browsers (localStorage), getrennt für jedes Restaurant, damit er beim nächsten Öffnen der Seite noch da ist. Er enthält nur die gewählten Gerichte mit Größe, Extras, Menüauswahl, Menge und Preis, aber keine Angaben zu Ihrer Person. Nach einer Bestellung oder wenn Sie ihn leeren, ist er leer.',
    'Nur für den aktuellen Browser-Tab (sessionStorage) merken wir uns außerdem die Tischnummer, wenn Sie einen Tisch-QR-Code gescannt haben, und die Postleitzahl, die Sie für eine Lieferung gewählt haben, sowie ob Sie den Hinweis, dass das Restaurant geschlossen hat, bereits weggeklickt haben. Öffnet das Restaurant die Seite als Vorschau in seiner Verwaltung, merkt sich der Tab auch das. Während der Bestellung halten wir im selben Tab außerdem Ihre Eingaben im Bestellformular fest (Name, E-Mail-Adresse, Telefonnummer, Anmerkungen sowie Rechnungs- und Lieferadresse), damit Sie nichts neu eingeben müssen, wenn Sie zur Speisekarte zurückgehen und danach wieder zur Kasse kommen. Diese Formulareingaben werden gelöscht, sobald Ihre Bestellung aufgegeben ist, und sind ebenso weg, wenn Sie den Tab vorher schließen. Tischnummer, Postleitzahl und Formulareingaben werden nach zwei Stunden auch im selben Tab nicht mehr verwendet. Alle diese Angaben verschwinden, wenn Sie den Tab schließen.',
    'Wir selbst setzen keine Cookies. Erst im Zahlungsschritt setzt Stripe eigene Cookies (__stripe_mid und __stripe_sid), um Betrug bei der Zahlung zu verhindern. Sie sind für die Zahlung unbedingt erforderlich (§ 25 Abs. 2 Nr. 2 TDDDG). Tracking-Cookies und Analysewerkzeuge verwenden wir nicht.',
  ],
  retentionHeading: 'Speicherdauer',
  retentionParagraphs: [
    'Wir speichern Bestelldaten so lange, wie das Steuer- und Handelsrecht das Restaurant zur Aufbewahrung verpflichtet.',
    'Danach werden sie gelöscht oder anonymisiert.',
  ],
  rightsHeading: 'Ihre Rechte',
  rightsParagraphs: [
    'Sie haben das Recht auf Auskunft, Berichtigung, Löschung, Einschränkung der Verarbeitung, Datenübertragbarkeit und Widerspruch.',
    'Wenden Sie sich dazu an das Restaurant. Sie haben außerdem das Recht, sich bei einer Datenschutzaufsichtsbehörde zu beschweren.',
  ],
  additionHeading: (legalName) => `Ergänzende Hinweise von ${legalName}`,
};
