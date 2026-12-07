import { Component, type ErrorInfo, type ReactNode } from "react";
import { WarningCircle } from "@phosphor-icons/react";
import { LiquidButton } from "./ui/animateui/LiquidButton";

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, message: "" };

  static getDerivedStateFromError(err: Error): ErrorBoundaryState {
    return { hasError: true, message: err.message || "Unexpected rendering failure" };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    void error;
    void info;
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-[60vh] flex items-center justify-center p-6" role="alert">
        <div className="bezel-outer max-w-md w-full">
          <div className="bezel-core p-6 space-y-4 text-center">
            <WarningCircle size={28} weight="light" className="text-rose-300 mx-auto" aria-hidden="true" />
            <div className="space-y-1">
              <h2 className="text-sm font-semibold text-zinc-100">Workspace Recovery Mode</h2>
              <p className="text-xs text-zinc-400">{this.state.message}</p>
            </div>
            <LiquidButton
              variant="primary"
              onClick={() => this.setState({ hasError: false, message: "" })}
            >
              Restore Workspace
            </LiquidButton>
          </div>
        </div>
      </div>
    );
  }
}
