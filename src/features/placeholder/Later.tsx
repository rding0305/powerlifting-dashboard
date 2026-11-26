/** A tab that isn't built yet: says what will be there and when, instead of an empty screen. */
import { Page } from '../../app/ui';

export function Later({ title, what, when }: { title: string; what: string; when: string }) {
  return (
    <Page title={title}>
      <p className="text-iron-2">
        {what} This arrives in {when}.
      </p>
    </Page>
  );
}
