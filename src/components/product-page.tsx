import Link from "next/link";
import SupportContact from "./support-contact";
import { Shell } from "./ui";
import BrandMark from "./brand-mark";
import { burgundyPresentationEnabled } from "@/lib/burgundy-preview-policy";
import { productPages, type ProductPageKey } from "@/lib/product-pages";

export default function ProductPage({ kind }: { kind: ProductPageKey }) {
  const page = productPages[kind];
  const supportPreview = kind === "support" && burgundyPresentationEnabled();
  return (
    <Shell active="methodology">
      <article className="vq-policy" data-policy={kind}>
        <header>
          <BrandMark />
          <span className="eyebrow">VEGAS QUANT · JOURNEYBUILT, LLC</span>
          <h1>{page.title}</h1>
          <p>{page.intro}</p>
          {supportPreview && (
            <div className="burgundy-support-entry">
              <Link href="/support/report">Report a malfunction</Link>
              <span>
                For app issues. Sign in is required to submit a report. Age verification may also be required.
              </span>
            </div>
          )}
        </header>
        {kind === "support" && <SupportContact />}
        <nav aria-label="Help and policies">
          {Object.entries(productPages).map(([key, value]) => (
            <Link
              key={key}
              href={`/${key}`}
              aria-current={key === kind ? "page" : undefined}
            >
              {key === "responsible-play"
                ? "Responsible play"
                : key === "about"
                  ? "About"
                  : key === "faq"
                    ? "FAQs"
                    : key === "support"
                      ? "Support"
                      : value.title}
            </Link>
          ))}
        </nav>
        {page.sections.map(([heading, body]) =>
          kind === "faq" ? (
            <details key={heading}>
              <summary>{heading}</summary>
              <p>{body}</p>
            </details>
          ) : (
            <section key={heading}>
              <h2>{heading}</h2>
              <p>{body}</p>
            </section>
          ),
        )}
        {kind === "responsible-play" ? (
          <div className="vq-help-actions">
            <a href="tel:18006973738">Call 1-800-MY-RESET</a>
            <a
              href="https://www.ncpgambling.org/help-treatment/"
              target="_blank"
              rel="noreferrer"
            >
              Find help & treatment ↗
            </a>
          </div>
        ) : null}
        {kind === "support" && !supportPreview && (
          <p>For app issues, sign in to submit a malfunction report. Age verification may also be required.</p>
        )}
        <div className="vq-help-actions">
          {kind === "support" && !supportPreview ? (
            <Link href="/support/report">Report a malfunction</Link>
          ) : null}
          <Link href="/faq">Read the FAQs</Link>
          <Link href="/membership">Open Account</Link>
          <Link href="/methodology">Research methodology</Link>
        </div>
      </article>
    </Shell>
  );
}
