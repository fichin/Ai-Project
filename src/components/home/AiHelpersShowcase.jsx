import SectionHead from './SectionHead'
import Reveal from './Reveal'
import { helperExamples } from './homeData'
import './AiHelpersShowcase.css'

// The three AI helpers, each with one example line and the quote it rests
// on: the same "every line shows where it comes from" layout as the real
// results on an application's page. Static copy, never the live API.
function AiHelpersShowcase() {
  return (
    <section className="home-section home-section-alt helpers-showcase">
      <Reveal>
        <SectionHead
          eyebrow="04 — AI HELPERS"
          heading="Drafts you can check, line by line."
          subcopy="Three helpers work from one job ad and your CV. Every line they write quotes where it comes from, and the server checks that each quote is really there."
        />
      </Reveal>

      <Reveal as="ul" className="helpers-showcase-cards">
        {helperExamples.map((example) => (
          <li key={example.id} className="helpers-showcase-card">
            <span className="helpers-showcase-tag">{example.tag}</span>
            <h3>{example.name}</h3>
            <p className="helpers-showcase-line">{example.line}</p>
            <blockquote className="helpers-showcase-quote">
              <span className="sr-only">{example.source}: </span>“{example.quote}”
            </blockquote>
            <p className="helpers-showcase-source" aria-hidden="true">
              {example.source}
            </p>
          </li>
        ))}
      </Reveal>
    </section>
  )
}

export default AiHelpersShowcase
