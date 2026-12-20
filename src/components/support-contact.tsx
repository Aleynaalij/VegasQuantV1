const supportEmail = "Michaelqa92@gmail.com";

export default function SupportContact() {
  return (
    <section aria-label="Private support">
      <h2>Locked out or need help?</h2>
      <p>
        For account access, billing, refunds, privacy or safety concerns, email
        us directly. No sign-in or age verification is required.
      </p>
      <p>
        <a
          className="text-link"
          href={`mailto:${supportEmail}?subject=Vegas%20Quant%20support`}
        >
          {supportEmail}
        </a>
      </p>
      <p>
        If your email app doesn’t open, copy the address above. Never send
        passwords, verification codes, payment details or identity documents.
      </p>
    </section>
  );
}
