/**
 * "Want a prayer written for your situation?" — rendered exactly as designed
 * but disabled: the server route it needs doesn't exist yet.
 */
export default function AskForPrayerBox() {
  return (
    <section className="px-page py-[clamp(64px,9vw,104px)]">
      <div className="mx-auto max-w-[760px] rounded-xl hairline border-parchment bg-lavender p-[clamp(28px,4vw,48px)]">
        <h2 className="font-serif text-[clamp(26px,3.4vw,36px)] leading-[1.22] font-normal text-walnut">
          Want a prayer written for your situation?
        </h2>
        <p className="mt-3.5 text-[17px] leading-relaxed text-lavender-ink">
          Describe what you&rsquo;re going through and we&rsquo;ll create a
          personal prayer grounded in Scripture.
        </p>
        <textarea
          placeholder="Tell us what's on your heart..."
          rows={5}
          disabled
          aria-describedby="ask-prayer-coming-soon"
          className="mt-[26px] w-full resize-y rounded-xl hairline border-parchment bg-amber px-[22px] py-5 font-serif text-[17px] leading-relaxed text-walnut placeholder:text-warmgray disabled:cursor-not-allowed"
        />
        <div className="mt-5 flex flex-wrap items-center gap-[18px]">
          <button
            type="button"
            disabled
            className="cursor-not-allowed rounded-xl border-none bg-linen px-7 py-[15px] text-base font-medium text-warmgray"
          >
            Create my prayer
          </button>
          <span id="ask-prayer-coming-soon" className="text-[15px] text-warmgray">
            Coming soon — only you will see what you write.
          </span>
        </div>
      </div>
    </section>
  );
}
