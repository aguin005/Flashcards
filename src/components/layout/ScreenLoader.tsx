import { Component, Suspense, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { CloudOff } from 'lucide-react';
import { Button, buttonClass } from '../ui/Button';
import { EmptyState, Spinner } from '../ui/primitives';

/** A spinner while a screen's file loads, and a way out when it cannot be loaded. */
export function ScreenLoader({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  return (
    <FailedScreen path={pathname}>
      <Suspense
        fallback={
          <div className="flex justify-center py-24">
            <Spinner />
          </div>
        }
      >
        {children}
      </Suspense>
    </FailedScreen>
  );
}

/**
 * Without this, one screen that fails takes the whole app off the page. It happens without a
 * connection, or when a new version has replaced the file this one asks for.
 */
class FailedScreen extends Component<{ path: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidUpdate(before: { path: string }, was: { failed: boolean }) {
    if (was.failed && this.state.failed && before.path !== this.props.path) this.setState({ failed: false });
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <EmptyState
        icon={<CloudOff className="size-6" />}
        title="This screen could not open"
        description="Check your connection, then reload. If Recall was just updated, reloading gets the new version."
        actions={
          <>
            {/* A full reload, because browsers can remember a file that failed. */}
            <Button onClick={() => window.location.reload()}>Reload</Button>
            <Link to="/" className={buttonClass('secondary')}>
              Go to dashboard
            </Link>
          </>
        }
      />
    );
  }
}
