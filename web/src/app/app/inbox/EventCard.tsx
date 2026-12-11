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
      {event.details.articles.length > 0 && (
        <ul className={styles.articles} data-testid="event-articles">
          {event.details.articles.map((article) => (
            <li key={article.url}>
              <a href={article.url} target="_blank" rel="noopener noreferrer nofollow">
                {article.title || article.url}
              </a>
            </li>
          ))}
        </ul>
      )}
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
