import { Hero, OrderedSections, QuickDonateBand, tplOf, type HomeData } from '../sections/HomeSections'

/**
 * Home page templates. All share the sections; each has its own cover slider
 * and look (see the `tpl-*` rules in globals.css and the template switches in HomeSections):
 *  - klasik:       full-width slider with slide tabs, quick donation band right under it
 *  - kategori:     centred fading slider, bold sans-serif headings, coloured bands
 *  - hayir-kapisi: block-based default layout; falls back to kategori look if unpublished
 *  - sade:         light split slider (text beside the image), airy campaign-first layout
 */
export function HomeTemplate({ data }: { data: HomeData }) {
  const template = tplOf(data)
  return (
    <>
      <Hero data={data} variant={template === 'vuslat' ? 'kategori' : template} />
      {template !== 'klasik' && <QuickDonateBand data={data} />}
      <OrderedSections data={data} />
    </>
  )
}
