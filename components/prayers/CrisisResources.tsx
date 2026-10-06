import { IconPhone } from "@tabler/icons-react";

/**
 * Shown alongside a prayer when the request suggests the person may be in
 * danger or thinking of harming themselves. Nigerian lines first, then
 * international. Numbers taken from findahelpline.com and mytherapist.ng in
 * October 2026; confirm each by calling it before launch.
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
        If you&rsquo;re in immediate danger, call <strong>112</strong>, free
        from any phone. Someone is also ready to listen:
      </p>
      <ul className="mt-4 flex flex-col gap-2 text-[15px] leading-relaxed text-walnut">
        <li>
          <strong>SURPIN</strong> (suicide and crisis support) &mdash; call{" "}
          <a href="tel:08000787746" className="text-sand-ink">
            0800 078 7746
          </a>
          , free, 24 hours
        </li>
        <li>
          <strong>MANI</strong> (Mentally Aware Nigeria Initiative) &mdash;
          call or text{" "}
          <a href="tel:08091116264" className="text-sand-ink">
            0809 111 6264
          </a>
        </li>
        <li>
          <strong>Women Safe House</strong> (domestic violence) &mdash; call{" "}
          <a href="tel:+2348121133399" className="text-sand-ink">
            0812 113 3399
          </a>
          ; in Lagos, the Domestic and Sexual Violence Agency on{" "}
          <a href="tel:08000333333" className="text-sand-ink">
            0800 0333 333
          </a>
          , free, 24 hours
        </li>
        <li>
          <strong>Cece Yara Child Helpline</strong> (under 18) &mdash; call{" "}
          <a href="tel:08008008001" className="text-sand-ink">
            0800 800 8001
          </a>
          , free, 24 hours
        </li>
        <li>
          <strong>Outside Nigeria</strong> &mdash;{" "}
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
