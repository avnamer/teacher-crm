import { Routes, Route, Navigate } from 'react-router-dom'
import AuthGate from './components/AuthGate.jsx'
import Layout from './components/Layout.jsx'
import Contacts from './pages/Contacts.jsx'
import ContactDetail from './pages/ContactDetail.jsx'
import WhatsApp from './pages/WhatsApp.jsx'
import WhatsAppGroups from './pages/WhatsAppGroups.jsx'
import Meetings from './pages/Meetings.jsx'
import Schools from './pages/Schools.jsx'
import SchoolVisit from './pages/SchoolVisit.jsx'
import Compare from './pages/Compare.jsx'
import Settings from './pages/Settings.jsx'
import VoiceLog from './pages/VoiceLog.jsx'
import NotFound from './pages/NotFound.jsx'

function App() {
  return (
    <AuthGate>
      <Routes>
        <Route element={<Layout />}>
          <Route path="/" element={<Navigate to="/contacts" replace />} />
          <Route path="/contacts" element={<Contacts />} />
          <Route path="/contacts/:id" element={<ContactDetail />} />
          <Route path="/whatsapp" element={<WhatsApp />} />
          <Route path="/whatsapp-groups" element={<WhatsAppGroups />} />
          <Route path="/meetings" element={<Meetings />} />
          <Route path="/schools" element={<Schools />} />
          <Route path="/schools/visit" element={<SchoolVisit />} />
          <Route path="/compare" element={<Compare />} />
          <Route path="/voice-log" element={<VoiceLog />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </AuthGate>
  )
}

export default App
