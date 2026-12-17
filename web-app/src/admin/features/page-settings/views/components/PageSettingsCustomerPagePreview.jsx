import { useState } from 'react';
import { Activity, ArrowUpRight, CalendarDays, Dumbbell, Eye, ShieldCheck, Smartphone, Target, Zap } from 'lucide-react';
import { customerPageDestinations, isSafeImageReference } from '../../models/pageSettingsModel';

const frame = 'space-y-3 overflow-hidden rounded-xl bg-[#0A0A0A] text-white';
const section = 'rounded-xl border border-[#303030] bg-[#111] p-4 sm:p-6';
const eyebrow = 'text-[10px] font-bold tracking-[0.2em] text-[#B6FF00]';
const previewIcons = { Activity, CalendarDays, Dumbbell, ShieldCheck, Smartphone, Target, Zap };

function Image({ src, alt, className = '' }) {
  const [failedSource, setFailedSource] = useState('');
  if (!isSafeImageReference(src) || failedSource === src) {
    return <div className={`grid min-h-28 place-items-center rounded-lg border border-dashed border-[#303030] bg-[#171717] p-3 text-center text-[10px] text-neutral-500 ${className}`}>Image preview unavailable</div>;
  }
  return <img src={src} alt={alt || ''} onError={() => setFailedSource(src)} className={`w-full rounded-lg object-cover ${className}`} />;
}

function PreviewCta({ label, destination = '' }) {
  return <span title={destination ? `Protected destination: ${destination}` : 'Preview only'} className="inline-flex max-w-full items-center gap-2 rounded-lg bg-[#B6FF00] px-3 py-2 text-xs font-bold text-black"><span className="break-words">{label}</span><ArrowUpRight size={15} className="shrink-0" /></span>;
}

function PageHeading({ eyebrow: eyebrowText, lines = [], description }) {
  return <div><p className={eyebrow}>{eyebrowText}</p><h3 className="mt-3 text-2xl font-black leading-tight sm:text-3xl">{lines.map((line, index) => <span key={`${index}-${line}`} className="block">{line}</span>)}</h3>{description && <p className="mt-3 max-w-2xl whitespace-pre-wrap text-sm leading-6 text-neutral-400">{description}</p>}</div>;
}

function AboutPreview({ sections: s }) {
  return <div className={frame}>
    <section className={`${section} grid gap-5 md:grid-cols-2 md:items-center`}><div><PageHeading eyebrowText={s.hero.eyebrow} lines={[s.hero.headingLine1, s.hero.headingLine2]} description={s.hero.description} /><div className="mt-4"><PreviewCta label={s.hero.ctaLabel} destination={customerPageDestinations.about.hero} /></div></div><Image src={s.hero.image} alt={s.hero.imageAlt} className="h-44 sm:h-56" /></section>
    <section className={section}><PageHeading eyebrowText={s.concept.eyebrow} lines={[s.concept.heading]} description={s.concept.description} /><div className="mt-4 grid gap-4 md:grid-cols-2"><h4 className="whitespace-pre-line text-xl font-black">{s.concept.secondaryStatement}</h4><div><p className="text-sm leading-6 text-neutral-400">{s.concept.supportingDescription}</p><div className="mt-3 flex flex-wrap gap-2">{s.concept.featureLabels.map((label, i) => <span key={i} className="inline-flex items-center gap-2 rounded-lg bg-[#263018] px-3 py-2 text-xs"><ShieldCheck size={15} className="text-[#B6FF00]" />{label}</span>)}</div></div></div></section>
    <section className={section}><PageHeading eyebrowText={s.missionVision.eyebrow} lines={s.missionVision.heading.split('\n')} /><div className="mt-4 grid gap-3 sm:grid-cols-2">{s.missionVision.cards.map((card) => { const Icon = card.id === 'mission' ? Target : Eye; return <article key={card.id} className="rounded-lg border border-[#303030] bg-[#171717] p-4"><Icon className="mb-3 text-[#B6FF00]" /><p className={eyebrow}>{card.label}</p><h4 className="mt-2 font-bold">{card.title}</h4><p className="mt-2 text-xs leading-5 text-neutral-400">{card.description}</p></article>; })}</div></section>
    <section className={`${section} grid gap-4 md:grid-cols-2 md:items-center`}><Image src={s.cafePromotion.image} alt={s.cafePromotion.imageAlt} className="h-40 sm:h-52" /><div><PageHeading eyebrowText={s.cafePromotion.eyebrow} lines={[s.cafePromotion.heading]} description={s.cafePromotion.description} /><div className="mt-4"><PreviewCta label={s.cafePromotion.ctaLabel} destination={customerPageDestinations.about.cafePromotion} /></div></div></section>
    <section className={`${section} bg-[#263018]`}><PageHeading eyebrowText={s.closingCta.eyebrow} lines={[s.closingCta.headingLine1, s.closingCta.headingLine2]} description={s.closingCta.description} /><div className="mt-4"><PreviewCta label={s.closingCta.buttonLabel} destination={customerPageDestinations.about.closingCta} /></div></section>
  </div>;
}

function OurPodPreview({ sections: s }) {
  return <div className={frame}>
    <section className={section}><PageHeading eyebrowText={s.hero.eyebrow} lines={[s.hero.headingLine1, s.hero.headingLine2]} description={s.hero.description} /><Image src={s.hero.image} alt={s.hero.imageAlt} className="mt-4 h-44 sm:h-56" /></section>
    <section className={section}><PageHeading eyebrowText={s.stepInside.eyebrow} lines={[s.stepInside.headingLine1, s.stepInside.headingLine2]} /><div className="mt-4 grid gap-3 sm:grid-cols-2">{s.stepInside.images.map((image) => <article key={image.id}><Image src={image.image} alt={image.imageAlt} className="h-36" /><p className="mt-2 text-xs text-neutral-400">{image.caption}</p></article>)}</div></section>
    <section className={section}><PageHeading eyebrowText={s.equipmentFeatures.eyebrow} lines={[s.equipmentFeatures.headingLine1, s.equipmentFeatures.headingLine2]} /><div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{s.equipmentFeatures.cards.map((card) => { const Icon = previewIcons[card.icon]; return <article key={card.id} className="rounded-lg border border-[#303030] bg-[#171717] p-3"><Icon className="mb-3 text-[#B6FF00]" /><p className={eyebrow}>{card.label}</p><h4 className="mt-2 font-bold">{card.title}</h4><p className="mt-2 text-xs leading-5 text-neutral-400">{card.description}</p></article>; })}</div></section>
    <section className={`${section} grid gap-4 md:grid-cols-2 md:items-center`}><Image src={s.builtAroundYou.image} alt={s.builtAroundYou.imageAlt} className="h-40 sm:h-52" /><div><PageHeading eyebrowText={s.builtAroundYou.eyebrow} lines={[s.builtAroundYou.headingLine1, s.builtAroundYou.headingLine2]} description={s.builtAroundYou.description} /><div className="mt-4"><PreviewCta label={s.builtAroundYou.ctaLabel} destination={customerPageDestinations['our-pod'].builtAroundYou} /></div></div></section>
    <section className={`${section} bg-[#263018]`}><PageHeading eyebrowText={s.closingCta.eyebrow} lines={[s.closingCta.headingLine1, s.closingCta.headingLine2]} /><div className="mt-4"><PreviewCta label={s.closingCta.buttonLabel} destination={customerPageDestinations['our-pod'].closingCta} /></div></section>
  </div>;
}

function ServicesPreview({ sections: s }) {
  return <div className={frame}>
    <section className={section}><PageHeading eyebrowText={s.hero.eyebrow} lines={[s.hero.headingLine1, s.hero.headingLine2]} description={s.hero.description} /><Image src={s.hero.image} alt={s.hero.imageAlt} className="mt-4 h-44 sm:h-56" /></section>
    <section className={section}><PageHeading eyebrowText={s.podRental.eyebrow} lines={[s.podRental.headingLine1, s.podRental.headingLine2]} description={`${s.podRental.descriptionBeforePolicy} 60-minute ${s.podRental.descriptionAfterPolicy}`} /><div className="mt-4 grid gap-3 sm:grid-cols-2">{s.podRental.cards.map((card) => <article key={card.id} className="rounded-lg border border-[#303030] bg-[#171717] p-4"><p className={eyebrow}>{card.eyebrow}</p><h4 className="mt-2 font-bold">{card.title}</h4><p className="mt-2 text-xs leading-5 text-neutral-400">{card.description}</p></article>)}</div></section>
    <section className={section}><PageHeading eyebrowText={s.connectedExperience.eyebrow} lines={[s.connectedExperience.headingLine1, s.connectedExperience.headingLine2]} /><div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{s.connectedExperience.cards.map((card) => { const Icon = previewIcons[card.icon]; return <article key={card.id} className="rounded-lg border border-[#303030] bg-[#171717] p-3"><Icon className="mb-3 text-[#B6FF00]" /><p className={eyebrow}>{card.eyebrow}</p><h4 className="mt-2 font-bold">{card.title}</h4><p className="mt-2 text-xs leading-5 text-neutral-400">{card.description}</p></article>; })}</div></section>
    <section className={section}><PageHeading eyebrowText={s.bookingProcess.eyebrow} lines={[s.bookingProcess.headingLine1, s.bookingProcess.headingLine2]} /><div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{s.bookingProcess.steps.map((step) => <article key={step.id} className="rounded-lg border border-[#303030] bg-[#171717] p-3"><p className={eyebrow}>{step.number}</p><h4 className="mt-2 font-bold">{step.title}</h4><p className="mt-2 text-xs leading-5 text-neutral-400">{step.description}</p></article>)}</div><p className="mt-4 text-xs text-neutral-400">Every workout is 60 minutes. A 15-minute cleaning and ventilation buffer separates sessions.</p></section>
    <section className={`${section} bg-[#263018]`}><PageHeading eyebrowText={s.closingCta.eyebrow} lines={[s.closingCta.headingLine1, s.closingCta.headingLine2]} /><div className="mt-4"><PreviewCta label={s.closingCta.buttonLabel} destination="/customer/login" /></div></section>
  </div>;
}

function CafePreview({ sections: s }) {
  return <div className={frame}>
    <section className={section}><PageHeading eyebrowText={s.hero.eyebrow} lines={[s.hero.headingLine1, s.hero.headingLine2]} description={s.hero.description} /><div className="relative mt-4"><Image src={s.hero.image} alt={s.hero.imageAlt} className="h-44 sm:h-56" /><div className="absolute bottom-3 left-3 rounded-lg bg-black/75 p-3"><p className={eyebrow}>{s.hero.overlayEyebrow}</p><h4 className="mt-1 font-bold">{s.hero.overlayHeading}</h4></div></div></section>
    <section className={section}><PageHeading eyebrowText={s.menuIntroduction.eyebrow} lines={[s.menuIntroduction.heading]} description={s.menuIntroduction.description} /><p className="mt-4 rounded-lg border border-dashed border-[#555] p-3 text-xs text-neutral-400">Cafe menu records are sample/operational data and are not included in this marketing editor.</p></section>
    <section className={`${section} grid gap-4 md:grid-cols-2 md:items-center`}><Image src={s.cafeExperience.image} alt={s.cafeExperience.imageAlt} className="h-40 sm:h-52" /><div><PageHeading eyebrowText={s.cafeExperience.eyebrow} lines={[s.cafeExperience.headingLine1, s.cafeExperience.headingLine2]} description={`${s.cafeExperience.paragraphOne}\n\n${s.cafeExperience.paragraphTwo}`} /><div className="mt-4"><PreviewCta label={s.cafeExperience.ctaLabel} destination="#menu" /></div></div></section>
    <section className={`${section} bg-[#263018]`}><PageHeading eyebrowText={s.closingCta.eyebrow} lines={[s.closingCta.headingLine1, s.closingCta.headingLine2]} /><div className="mt-4"><PreviewCta label={s.closingCta.buttonLabel} destination="#menu" /></div></section>
  </div>;
}

function FaqPreview({ sections: s }) {
  const [openId, setOpenId] = useState('whatIsFitPod');
  const [categoryId, setCategoryId] = useState('all');
  const activeCategory = s.questions.categories.find((category) => category.id === categoryId);
  const items = categoryId === 'all' ? s.questions.items : s.questions.items.filter((item) => item.categoryId === categoryId);
  return <div className={frame}>
    <section className={section}><PageHeading eyebrowText={s.hero.eyebrow} lines={[s.hero.headingLine1, s.hero.headingLine2]} description={s.hero.description} /></section>
    <section className={section}><div className="flex flex-wrap gap-2">{s.questions.categories.map((category) => <button type="button" key={category.id} aria-pressed={categoryId === category.id} onClick={() => { setCategoryId(category.id); setOpenId(''); }} className={`rounded-full border px-3 py-2 text-xs ${categoryId === category.id ? 'border-[#B6FF00] bg-[#B6FF00] text-black' : 'border-[#303030] text-neutral-300'}`}>{category.label}</button>)}</div><div className="mt-3 space-y-2">{items.map((item) => <article key={item.id} className="rounded-lg border border-[#303030] bg-[#171717]"><button type="button" aria-expanded={openId === item.id} onClick={() => setOpenId(openId === item.id ? '' : item.id)} className="flex w-full items-start justify-between gap-3 p-3 text-left text-sm font-semibold">{item.question}<span className="text-[#B6FF00]">{openId === item.id ? '−' : '+'}</span></button>{openId === item.id && <p className="px-3 pb-3 text-xs leading-5 text-neutral-400">{item.answer}</p>}</article>)}</div>{activeCategory && <p className="sr-only">Preview filter: {activeCategory.label}</p>}</section>
    <section className={`${section} bg-[#171717]`}><PageHeading eyebrowText={s.contactCta.eyebrow} lines={[s.contactCta.heading]} description={s.contactCta.description} /><div className="mt-4"><PreviewCta label={s.contactCta.buttonLabel} destination={customerPageDestinations.faq.contactCta} /></div></section>
  </div>;
}

function ContactPreview({ sections: s }) {
  return <div className={frame}>
    <section className={section}><PageHeading eyebrowText={s.hero.eyebrow} lines={[s.hero.headingLine1, s.hero.headingLine2]} description={s.hero.description} /></section>
    <section className="grid gap-3 lg:grid-cols-[1.2fr_1fr]">
      <div className={section}><h4 className="font-semibold">{s.formContent.heading}</h4><div className="mt-3 space-y-2">{s.formContent.fields.map((field) => <div key={field.id} className="rounded-lg border border-[#303030] bg-[#171717] p-3"><p className="text-xs text-neutral-400">{field.label}</p><p className="mt-1 text-xs text-neutral-600">{field.placeholder}</p></div>)}</div><span className="mt-3 inline-flex rounded-lg bg-[#B6FF00] px-3 py-2 text-xs font-bold text-black">{s.formContent.submitLabel}</span><p className="mt-3 text-[10px] text-neutral-500">{s.formContent.privacyNotice}</p><p className="mt-2 text-[10px] text-amber-300">Preview form is inert; no message is submitted.</p></div>
      <div className={section}><h4 className="whitespace-pre-line font-semibold">{s.contactDetails.heading}</h4><p className="mt-2 text-xs text-neutral-400">{s.contactDetails.introduction}</p><div className="mt-3 space-y-3 text-xs"><p><span className={eyebrow}>{s.contactDetails.phoneLabel}</span><br />{s.contactDetails.phoneValue}</p><p><span className={eyebrow}>{s.contactDetails.emailLabel}</span><br />{s.contactDetails.emailValue}</p><p><span className={eyebrow}>{s.contactDetails.addressLabel}</span><br />{s.contactDetails.addressLine1}<br />{s.contactDetails.addressLine2}</p></div></div>
    </section>
    <section className={section}><PageHeading eyebrowText={s.location.eyebrow} lines={[s.location.heading]} /><div className="mt-3 grid min-h-28 place-items-center rounded-lg border border-[#303030] bg-[#202020] p-4 text-center text-xs text-neutral-400">{s.location.placeholder}</div></section>
    <section className={section}><div className="space-y-2">{s.faq.items.map((item) => <article key={item.id} className="rounded-lg border border-[#303030] bg-[#171717] p-3"><h4 className="text-sm font-semibold">{item.question}</h4><p className="mt-2 text-xs leading-5 text-neutral-400">{item.answer}</p></article>)}</div><div className="mt-3"><PreviewCta label={s.faqCta.buttonLabel} destination={customerPageDestinations.contact.faqCta} /></div></section>
  </div>;
}

const previews = {
  about: AboutPreview,
  'our-pod': OurPodPreview,
  services: ServicesPreview,
  cafe: CafePreview,
  faq: FaqPreview,
  contact: ContactPreview,
};

export default function PageSettingsCustomerPagePreview({ targetId, content }) {
  const Preview = previews[targetId];
  return Preview ? <Preview sections={content.sections} /> : <p className="rounded-lg bg-adm-chip p-4 text-xs text-adm-muted">Preview is unavailable for this content target.</p>;
}
