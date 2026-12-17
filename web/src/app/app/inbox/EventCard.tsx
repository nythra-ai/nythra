import type { WatcherEvent } from "@nythra/shared";
import { Markdown } from "@/components/Markdown";
import styles from "../watchers/watchers.module.css";

export function EventCard({ event, onRead }: { event: WatcherEvent; onRead?: () => void }) {
  return (
    <article className={event.readAt ? styles.event : styles.eventUnread} data-testid="inbox-event" data-kind={event.kind}>
      <header className={styles.eventHead}>
        <h3 className={styles.eventTitle}>{event.title}</h3>
        <span className={styles.meta}>{new Date(event.createdAt).toLocaleString("en", { dateStyle: "medium", timeStyle: "short" })}</span>
      </header>
      {event.summary && <Markdown text={event.summary} />}
      {event.details.reason && <p className={styles.note}>Why: {event.details.reason}</p>}
      {event.details.changes.map((change) => (
        <details key={change.target} className={styles.diff} data-testid="event-diff">
          <summary>What changed on {change.target}</summary>
          <ul>
            {change.removed.map((line, index) => (
              <li key={`r${index}`} className={styles.removed}>
                − {line}
              </li>
            ))}
            {change.added.map((line, index) => (
              <li key={`a${index}`} className={styles.added}>
                + {line}
              </li>
            ))}
          </ul>
        </details>
      ))}
      {event.details.briefing && <Briefing event={event} />}
      {event.details.articles.length > 0 &&
        (event.details.briefing ? (
          <ol className={styles.articles} data-testid="event-articles">
            {event.details.articles.map((article, index) => (
              <li key={article.url} id={`${event.id}-a${index + 1}`}>
                <a href={article.url} target="_blank" rel="noopener noreferrer nofollow">
                  {article.title || article.url}
                </a>
              </li>
            ))}
          </ol>
        ) : (
          <ul className={styles.articles} data-testid="event-articles">
            {event.details.articles.map((article) => (
              <li key={article.url}>
                <a href={article.url} target="_blank" rel="noopener noreferrer nofollow">
                  {article.title || article.url}
                </a>
              </li>
            ))}
          </ul>
        ))}
      {event.details.sources.length > 0 && !event.details.articles.length && (
        <p className={styles.note}>
          Source:{" "}
          {event.details.sources.map((source, index) => (
            <span key={source}>
              {index ? ", " : ""}
              <a href={source} target="_blank" rel="noopener noreferrer nofollow" className={styles.link}>
                {source}
              </a>
            </span>
          ))}
        </p>
      )}
      {onRead && !event.readAt && (
        <button type="button" className={styles.textButton} onClick={onRead}>
          Mark as read
        </button>
      )}
    </article>
  );
}

/** A Trend Briefing: lines grouped by topic, each with its article numbers and whether code could match it. */
function Briefing({ event }: { event: WatcherEvent }) {
  const items = event.details.briefing ?? [];
  const topics = [...new Set(items.map((item) => item.topic))];
  return (
    <div className={styles.briefing} data-testid="briefing">
      {topics.map((topic) => (
        <section key={topic}>
          <h4 className={styles.briefingTopic}>{topic}</h4>
          <ul className={styles.briefingItems}>
            {items
              .filter((item) => item.topic === topic)
              .map((item, index) => (
                <li key={index} data-testid="briefing-item" data-verified={item.verified ? "yes" : "no"}>
                  <span>
                    {item.text}{" "}
                    {item.sources.map((number) => (
                      <a key={number} href={`#${event.id}-a${number}`} className={styles.citation}>
                        [{number}]
                      </a>
                    ))}
                  </span>
                  <span className={item.verified ? styles.verified : styles.unconfirmed}>{item.verified ? "Verified" : "Couldn\u2019t confirm"}</span>
                  {item.evidence && (
                    <details className={styles.evidence}>
                      <summary>The article&apos;s words</summary>
                      <blockquote>“{item.evidence}”</blockquote>
                    </details>
                  )}
                </li>
              ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
