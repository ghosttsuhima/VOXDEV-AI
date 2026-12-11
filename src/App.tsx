import React, { useState } from "react";
import { LoginPage } from "./pages/LoginPage";
import { WorkspacePage } from "./pages/WorkspacePage";

interface AuthUser {
  id: string;
  name: string;
  email: string;
}

export const App: React.FC = () => {
  const [user, setUser] = useState<AuthUser | null>(null);

  if (!user) {
    return <LoginPage onLoginSuccess={(loggedInUser) => setUser(loggedInUser)} />;
  }

  return (
    <WorkspacePage
      onSendMessage={(payload) => {
        console.log("Prompt submitted:", payload);
      }}
    />
  );
};

export default App;
