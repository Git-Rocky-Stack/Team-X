interface TurnFailureNoticeProps {
  employeeName: string;
  /**
   * The orchestrator's `work.failed` text, shown as it is: a privacy refusal or
   * a missing key is written to name the provider and the way out.
   */
  error: string;
}

/** Why an employee's reply did not come. */
export function TurnFailureNotice({ employeeName, error }: TurnFailureNoticeProps) {
  return (
    <div role="alert" className="tray px-4 py-3 text-body-sm">
      <strong className="text-fault">{employeeName} could not reply.</strong> {error}
    </div>
  );
}
