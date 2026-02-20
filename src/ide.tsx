import React from 'react';
import ReactDOM from 'react-dom/client';
import { IDEWindow } from './windows/IDEWindow';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <IDEWindow />
  </React.StrictMode>
);
