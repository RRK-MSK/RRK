import Link from "next/link";

import { getEventCtaLabel } from "@/lib/event-booking-mode";
import { getPosterEventStyleClass, isBeerCardAnimation } from "@/lib/event-card-style";
import { PosterBeerFill } from "@/components/site/poster-beer-fill";

import type { PosterEvent } from "./poster-calendar";

type GaazNearestBlockProps = {
  events: PosterEvent[];
};

export function GaazNearestBlock({ events }: GaazNearestBlockProps) {
  const sortedEvents = [...events].sort((left, right) => {
    const leftTime = left.startsAt ? new Date(left.startsAt).getTime() : Number.MAX_SAFE_INTEGER;
    const rightTime = right.startsAt ? new Date(right.startsAt).getTime() : Number.MAX_SAFE_INTEGER;
    return leftTime - rightTime;
  });

  return (
    <section className="site-section gaaz-nearest-section" aria-label="События клуба">
      {sortedEvents.length > 0 ? (
        <div className="gaaz-events-marquee">
          <div className="gaaz-events-track">
            {sortedEvents.map((event) => {
              const eventHref = event.id ? `/events/${event.id}` : "/#schedule";
              const cardKey = `${event.id ?? event.title}-${event.date}-${event.time}`;

              return (
                <article
                  key={cardKey}
                  className={[
                    "poster-event-card",
                    `poster-event-${event.tone}`,
                    getPosterEventStyleClass(event.cardColor, event.cardAnimation),
                    "gaaz-nearest-card",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                >
                  {isBeerCardAnimation(event.cardAnimation) ? <PosterBeerFill /> : null}
                  <div className="gaaz-nearest-card-head">
                    <h3>{event.title}</h3>
                    <p className="gaaz-nearest-datetime">
                      <strong>{event.date}</strong>
                      <span>{event.time}</span>
                    </p>
                  </div>
                  <p className="gaaz-nearest-price">{event.displayPrice ?? event.price}</p>
                  {event.id ? (
                    <Link
                      href={eventHref}
                      className="site-button primary poster-event-register gaaz-nearest-cta"
                    >
                      {getEventCtaLabel(event.bookingMode)}
                    </Link>
                  ) : null}
                </article>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="gaaz-nearest-layout">
          <div className="gaaz-nearest-empty">
            <p>Скоро анонсируем новые встречи</p>
            <Link href="/#schedule" className="site-button primary poster-event-register gaaz-nearest-cta">
              Смотреть афишу
            </Link>
          </div>
        </div>
      )}
    </section>
  );
}