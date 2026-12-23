import { Component, type ErrorInfo, type ReactNode } from 'react';

import { Glass, Plate } from '@/components/console';
import { Button } from '@/components/ui/button.js';

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
  componentName?: string;
}

interface State {
  hasError: boolean;
  error: Error | null;
  errorInfo: ErrorInfo | null;
}

/** Keeps one failing view from taking the window down, and says what to do about it. */
export class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
      errorInfo: null,
    };
  }

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { hasError: true, error };
  }

  override componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    console.error('Error Boundary caught an error:', error, errorInfo);
    this.setState({
      error,
      errorInfo,
    });
  }

  override render(): ReactNode {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback;
      }

      return (
        <Plate title="This view failed" bodyClassName="space-y-4">
          <p className="max-w-[72ch] text-body">
            {this.props.componentName ?? 'A view'} stopped with an error. Your data is safe. Try
            again, or reload the app if it keeps failing.
          </p>
          <div className="flex gap-2">
            <Button
              size="sm"
              onClick={() => this.setState({ hasError: false, error: null, errorInfo: null })}
            >
              Try again
            </Button>
            <Button variant="outline" size="sm" onClick={() => window.location.reload()}>
              Reload app
            </Button>
          </div>
          <Glass className="max-h-64 overflow-auto p-4">
            <pre className="whitespace-pre-wrap text-code-sm text-fault">
              {this.state.error?.toString()}
            </pre>
            {this.state.errorInfo ? (
              <pre className="mt-3 whitespace-pre-wrap text-code-sm text-muted-foreground">
                {this.state.errorInfo.componentStack}
              </pre>
            ) : null}
          </Glass>
        </Plate>
      );
    }

    return this.props.children;
  }
}
