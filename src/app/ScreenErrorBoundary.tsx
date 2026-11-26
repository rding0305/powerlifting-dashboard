/**
 * Catches a screen that fails while loading or drawing (a lazy screen's file can't be fetched
 * offline, or an old tab asks for files a new deploy replaced) so the tabs stay usable and a
 * reload is one tap away. Reset when the address changes.
 */
import { Component, type ReactNode } from 'react';
import { Button, Problem } from './ui';

export class ScreenErrorBoundary extends Component<
  { children: ReactNode; resetKey: string },
  { failed: boolean; key: string }
> {
  override state = { failed: false, key: this.props.resetKey };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  static getDerivedStateFromProps(
    props: { resetKey: string },
    state: { failed: boolean; key: string },
  ): { failed: boolean; key: string } | null {
    return props.resetKey === state.key ? null : { failed: false, key: props.resetKey };
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="flex flex-col gap-4">
        <Problem>
          This screen couldn’t load. Check your connection, then reload; your logged sets are safe.
        </Problem>
        <div>
          <Button
            onClick={() => {
              window.location.reload();
            }}
          >
            Reload
          </Button>
        </div>
      </div>
    );
  }
}
