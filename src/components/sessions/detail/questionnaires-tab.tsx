import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { CustomInstrumentResult } from "@/components/sessions/detail/custom-instrument-result";
import { cn } from "@/lib/utils";
import { customIdOf } from "@/lib/custom-instruments";
import { scoreTlx, scoreUeqS, type TlxScore, type UeqScore } from "@/lib/instruments";
import { susShown } from "@/lib/session-page";
import { SUS_QUESTIONS, calculateSusScore, getSusLabel } from "@/lib/sus";
import type { CustomInstrument, InstrumentAnswer, TestSessionWithRelations } from "@/types";

/**
 * The NASA-TLX and UEQ-S scores when there are any, then what was answered to
 * the questionnaires the evaluator wrote, then the SUS score and its answers when
 * the study gives SUS or SUS was answered.
 */
export function QuestionnairesTab({ session }: { session: TestSessionWithRelations }) {
  const answers: InstrumentAnswer[] = session.instrument_answers ?? [];
  const tlx = scoreTlx(answers);
  const ueq = scoreUeqS(answers);
  const own = ownResults(answers, session.templates?.custom_instruments ?? []);
  const sus = susShown({
    instruments: session.templates?.instruments,
    susAnswers: session.sus_answers?.length ?? 0,
  });

  if (!tlx && !ueq && own.length === 0 && !sus) {
    return (
      <Card>
        <CardContent>
          <p className="text-muted-foreground">No questionnaire answered yet.</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <>
      <InstrumentScores tlx={tlx} ueq={ueq} />
      {own.length > 0 && (
        <div className="mb-4 space-y-4">
          {own.map(({ id, definition, rows }) => (
            <CustomInstrumentResult key={id} definition={definition} rows={rows} />
          ))}
        </div>
      )}
      {sus && <SusCard session={session} />}
    </>
  );
}

/**
 * The own questionnaires among the answers, each version by itself, in the
 * template's order. One whose definition could not be read comes last.
 */
function ownResults(answers: InstrumentAnswer[], versions: readonly CustomInstrument[]) {
  const byId = new Map<string, InstrumentAnswer[]>();
  for (const row of answers) {
    const id = customIdOf(row.instrument);
    if (id) byId.set(id, [...(byId.get(id) ?? []), row]);
  }
  return [...byId]
    .map(([id, rows]) => ({ id, rows, definition: versions.find((v) => v.id === id) }))
    .sort((a, b) => (a.definition?.sort_order ?? Infinity) - (b.definition?.sort_order ?? Infinity) || 0);
}

function SusCard({ session }: { session: TestSessionWithRelations }) {
  return (
    <Card>
      <CardContent>
        {(!session.sus_answers || session.sus_answers.length === 0) ? (
          <p className="text-muted-foreground">No SUS questionnaire completed.</p>
        ) : (
          <div className="space-y-4">
            {(() => {
              const susScore = calculateSusScore(session.sus_answers);
              const label = susScore != null ? getSusLabel(susScore) : null;
              return (
                <>
                  {susScore != null && (
                    <div className="flex items-center gap-3 rounded-lg border p-4">
                      <div>
                        <p className="text-sm text-muted-foreground">SUS Score</p>
                        <p className={cn(
                          "text-3xl font-bold",
                          susScore >= 68 ? "text-green-700 dark:text-green-400" :
                          susScore >= 51 ? "text-amber-700 dark:text-amber-400" :
                          "text-red-600 dark:text-red-400",
                        )}>
                          {susScore.toFixed(1)}
                        </p>
                      </div>
                      <Badge variant="secondary" className="text-sm">
                        {label}
                      </Badge>
                    </div>
                  )}
                  <div className="space-y-2">
                    {[...session.sus_answers]
                      .sort((a, b) => a.question_number - b.question_number)
                      .map((a) => (
                        <div
                          key={a.id}
                          className="flex items-center justify-between rounded-md border p-3"
                        >
                          <p className="text-sm">
                            <span className="font-medium">Q{a.question_number}.</span>{" "}
                            {SUS_QUESTIONS[a.question_number - 1]}
                          </p>
                          <Badge variant="outline">{a.score}/5</Badge>
                        </div>
                      ))}
                  </div>
                </>
              );
            })()}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// Scores for the extra standardized questionnaires (NASA-TLX, UEQ-S),
// shown above the SUS breakdown when the session collected them.
function InstrumentScores({ tlx, ueq }: { tlx: TlxScore | null; ueq: UeqScore | null }) {
  if (!tlx && !ueq) return null;

  return (
    <div className="mb-4 grid gap-4 lg:grid-cols-2">
      {tlx && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">NASA-TLX (Raw)</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            <p className="text-3xl font-bold">
              {tlx.overall.toFixed(1)}
              <span className="ml-1 text-sm font-normal text-muted-foreground">
                / 100 workload
              </span>
            </p>
            <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm">
              {tlx.subscales.map((s) => (
                <div key={s.label} className="flex justify-between">
                  <span className="text-muted-foreground">{s.label}</span>
                  <span className="font-medium">{s.score}</span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
      {ueq && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">UEQ-S</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            <p className="text-3xl font-bold">
              {ueq.overall.toFixed(2)}
              <span className="ml-1 text-sm font-normal text-muted-foreground">
                / scale −3…+3
              </span>
            </p>
            <div className="space-y-1 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Pragmatic quality</span>
                <span className="font-medium">{ueq.pragmatic.toFixed(2)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Hedonic quality</span>
                <span className="font-medium">{ueq.hedonic.toFixed(2)}</span>
              </div>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
