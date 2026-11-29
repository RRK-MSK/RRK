export const dynamic = "force-dynamic";

import { BroadcastComposer } from "@/components/crm/broadcast-composer";
import { BroadcastResumeButton } from "@/components/crm/broadcast-resume-button";
import { MetricGrid, PageHeader, SectionCard, StatusBadge } from "@/components/crm/ui";
import { getBroadcastPageData } from "@/lib/telegram-broadcast";

export default async function BroadcastPage() {
  const data = await getBroadcastPageData();
  const total = data.reachable + data.blocked;
  const subscriberLabel =
    total > data.subscribers.length ? `последние ${data.subscribers.length} из ${total}` : String(data.subscribers.length);
  const lastBroadcast = data.broadcasts[0];

  return (
    <div className="page-stack">
      <PageHeader
        eyebrow="Telegram · Новости"
        title="Рассылка"
        description="Новости и анонсы уходят в личные сообщения бота. Получат только те, кто нажал /start или открыл мини-приложение и не отписался."
      />

      {data.notice ? (
        <section className="section-block">
          <p className="broadcast-note">{data.notice}</p>
        </section>
      ) : null}

      <SectionCard
        title="Кому можно написать"
        description="Бот не умеет писать первым по @username. В списке только люди, которые сами открыли бота."
      >
        <MetricGrid
          items={[
            { label: "Можно написать", value: String(data.reachable), hint: "Получат следующую рассылку" },
            { label: "Недоступны", value: String(data.blocked), hint: "Заблокировали бота или нажали /stop" },
            {
              label: "Последняя рассылка",
              value: lastBroadcast ? lastBroadcast.statusLabel : "—",
              hint: lastBroadcast ? lastBroadcast.title : "Ещё не отправляли",
            },
            { label: "Всего в базе", value: String(total), hint: "Включая тех, кому писать нельзя" },
          ]}
        />
      </SectionCard>

      {data.tablesReady ? (
        <SectionCard
          title="Новое сообщение"
          description="Предпросмотр приходит админу в личку от бота. Картинок можно приложить до 10."
        >
          <BroadcastComposer reachable={data.reachable} botConfigured={data.botConfigured} />
        </SectionCard>
      ) : null}

      <SectionCard title="История" description="Что уже уходило подписчикам и где отправка ещё не закончилась." rightLabel={String(data.broadcasts.length)}>
        {data.broadcasts.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Когда</th>
                  <th>Название</th>
                  <th>Статус</th>
                  <th>Доставка</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {data.broadcasts.map((broadcast) => {
                  const undelivered = broadcast.failed + broadcast.blocked;
                  return (
                    <tr key={broadcast.id}>
                      <td>{broadcast.createdAt}</td>
                      <td>{broadcast.title}</td>
                      <td>
                        <StatusBadge value={broadcast.statusLabel} />
                      </td>
                      <td>
                        {broadcast.sent} из {broadcast.audience}
                        {undelivered > 0 ? ` · не дошло ${undelivered}` : ""}
                      </td>
                      <td>{broadcast.status === "sending" ? <BroadcastResumeButton id={broadcast.id} /> : null}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="broadcast-note">Рассылок пока нет.</p>
        )}
      </SectionCard>

      <SectionCard title="Подписчики" description="Отсюда видно, кто вообще может получить новость." rightLabel={subscriberLabel}>
        {data.subscribers.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Человек</th>
                  <th>Telegram</th>
                  <th>Откуда</th>
                  <th>Статус</th>
                  <th>Был в боте</th>
                </tr>
              </thead>
              <tbody>
                {data.subscribers.map((subscriber) => (
                  <tr key={subscriber.chatId}>
                    <td>{subscriber.name}</td>
                    <td>{subscriber.telegram}</td>
                    <td>{subscriber.source}</td>
                    <td>
                      <StatusBadge value={subscriber.status} />
                    </td>
                    <td>{subscriber.seenAt}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="broadcast-note">
            Пока никого нет. Человек попадает сюда, когда нажимает Start у бота или заходит в мини-приложение. Те, кто был раньше, появятся после следующего визита.
          </p>
        )}
      </SectionCard>
    </div>
  );
}
