import { IconPhone } from "@tabler/icons-react";

/**
 * Shown alongside a prayer when the request suggests the person may be in
 * danger or thinking of harming themselves. Irish lines first, then
 * international. Numbers checked September 2026.
 */
export default function CrisisResources() {
  return (
    <aside
      aria-label="Support lines"
      className="rounded-xl hairline border-parchment bg-sand p-6"
    >
      <div className="flex items-center gap-2.5">
        <IconPhone size={19} className="text-sand-ink" aria-hidden />
        <h3 className="font-serif text-[21px] font-normal text-walnut">
          You don&rsquo;t have to carry this alone
        </h3>
      </div>
      <p className="mt-2.5 text-[15px] leading-relaxed text-sand-ink">
        If you&rsquo;re in immediate danger, call <strong>112</strong> or{" "}
        <strong>999</strong>. Someone is also ready to listen, any hour:
      </p>
      <ul className="mt-4 flex flex-col gap-2 text-[15px] leading-relaxed text-walnut">
        <li>
          <strong>Samaritans</strong> (Ireland &amp; UK) &mdash; call{" "}
          <a href="tel:116123" className="text-sand-ink">
            116 123
          </a>
          , free, 24 hours
        </li>
        <li>
          <strong>Pieta</strong> (self-harm and suicide, Ireland) &mdash; call{" "}
          <a href="tel:1800247247" className="text-sand-ink">
            1800 247 247
          </a>{" "}
          or text HELP to 51444
        </li>
        <li>
          <strong>Text About It</strong> (Ireland) &mdash; text HELLO to 50808
        </li>
        <li>
          <strong>Women&rsquo;s Aid</strong> (Ireland) &mdash; call{" "}
          <a href="tel:1800341900" className="text-sand-ink">
            1800 341 900
          </a>
          , 24 hours
        </li>
        <li>
          <strong>Childline</strong> (Ireland, under 18) &mdash; call{" "}
          <a href="tel:1800666666" className="text-sand-ink">
            1800 66 66 66
          </a>
        </li>
        <li>
          <strong>Outside Ireland</strong> &mdash;{" "}
          <a
            href="https://findahelpline.com"
            target="_blank"
            rel="noopener noreferrer"
            className="text-sand-ink"
          >
            findahelpline.com
          </a>{" "}
          lists free, confidential lines by country (in the US, call or text
          988)
        </li>
      </ul>
    </aside>
  );
}
