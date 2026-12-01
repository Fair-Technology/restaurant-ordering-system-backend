import type { PrivacyNoticeTexts } from './types';

export const en: PrivacyNoticeTexts = {
  controllerHeading: 'Controller',
  controllerParagraphs: (i, address) => [
    `${i.legalName}, ${address}.`,
    `Phone: ${i.phone}. Email: ${i.email}.`,
    'The restaurant is responsible for the diner data collected through this ordering site.',
  ],
  dataHeading: 'What data we process and why',
  dataParagraphs: [
    'We process your name, email address, phone number, the contents of your order, optionally kitchen notes and – if you give it, or for orders over €250 – your billing address. The restaurant keeps invoices with your name and address for eight years. For delivery orders we also process your delivery address; everyone at the restaurant who handles orders sees it and your phone number so the order can be delivered. The delivery address is not printed on the invoice.',
    'We do this to take, prepare and hand over your order and to contact you about it (Art. 6(1)(b) GDPR).',
    "Please don't enter health information in the notes.",
    'If you redeem a discount or voucher code, we store it with the order. If the restaurant offers loyalty vouchers, we count your accepted orders by your email address. We email you a voucher only if you tick the box when ordering (Art. 6(1)(a) GDPR); leave it unticked next time and none is sent.',
  ],
  processorHeading: 'Processor',
  processorParagraphs: (identity) => [
    `${identity.operator.legalName}, ${identity.operator.address}, runs the ordering software for the restaurant.`,
    'It does so as a processor under Art. 28 GDPR and only on the restaurant’s instructions. The data is stored in the EU.',
  ],
  subProcessorsHeading: 'Sub-processors',
  paymentHeading: 'Payment',
  paymentParagraphs: (stripePrivacyUrl) => [
    'You pay online by card, Apple Pay or Google Pay. Stripe handles the payment. Your full card and payment details go directly from your browser to Stripe and do not pass through the ordering software.',
    'Stripe processes this payment data as an independent controller.',
    'Your payment details are not saved for later orders, and no customer account is created at Stripe.',
    'To take the payment, this site loads Stripe’s Stripe.js script from Stripe’s servers at the payment step only. Stripe.js sends Stripe information about your device, your browser and how you use the page so that Stripe can detect fraud.',
    `Stripe’s privacy notice is at ${stripePrivacyUrl}.`,
  ],
  storageHeading: 'Storage on your device',
  storageParagraphs: [
    'We keep your basket in your browser’s local storage (localStorage), separately for each restaurant, so it is still there the next time you open the site. It holds only the dishes you chose, with size, extras, combo choices, quantity and price, and nothing about you. After you order, or when you empty it, it is empty.',
    'For the current browser tab only (sessionStorage) we also remember your table number if you scanned a table QR code, the postcode you chose for delivery, and whether you have dismissed the notice that the restaurant is closed. When the restaurant opens the site as a preview in its admin, the tab remembers that too. During checkout the same tab also keeps what you have typed into the order form (name, email address, phone number, notes, and billing and delivery address), so that you do not lose it if you go back to the menu and return to checkout. This form data is deleted as soon as your order is placed, and it is gone as well if you close the tab before that. The table number, the postcode and the form data are no longer used after two hours, even in the same tab. All of this information is gone when you close the tab.',
    'We set no cookies ourselves. Only at the payment step does Stripe set its own cookies (__stripe_mid and __stripe_sid) to prevent payment fraud. They are strictly necessary for the payment (§ 25(2) no. 2 TDDDG). We use no tracking cookies and no analytics.',
  ],
  retentionHeading: 'How long data is kept',
  retentionParagraphs: [
    'We keep order data for as long as tax and commercial law requires the restaurant to keep order records.',
    'After that it is deleted or anonymised.',
  ],
  rightsHeading: 'Your rights',
  rightsParagraphs: [
    'You have the right of access, correction, erasure, restriction of processing, data portability and objection.',
    'Contact the restaurant to use them. You also have the right to complain to a data-protection authority.',
  ],
  additionHeading: (legalName) => `Additional information from ${legalName}`,
};
