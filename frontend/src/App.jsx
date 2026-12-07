import { API_URL } from "./api";
import React, { useContext, useEffect, useState, Suspense } from 'react'
import "./App.css"
import { BrowserRouter as Router, Navigate, Routes, Route, useLocation } from "react-router-dom"
import Home from "./pages/Home";
import Appointment from "./pages/Appointment";
import Online from "./pages/Online";
const ConsultationRoom = React.lazy(() => import("./pages/ConsultationRoom"));
import Register from "./pages/Register";
import Login from "./pages/Login";
import { ToastContainer } from 'react-toastify';
import 'react-toastify/dist/ReactToastify.css';
import Navbar from "./components/Navbar.jsx";
import Footer from "./components/footer.jsx";
import axios from "axios";
import { Context } from "./main";

const AppLayout = () => {
  const { isAuthenticated, setIsAuthenticated, setUser } = useContext(Context);
  const [checkingSession, setCheckingSession] = useState(true);
  const location = useLocation();
  const isConsultationPage = location.pathname.startsWith("/consultation/");

  useEffect(() => {
    const controller = new AbortController();
    const fetchUser = async () => {
      try {
        const response = await axios.get(
          `${API_URL}/api/v1/user/patient/me`,
          { withCredentials: true, signal: controller.signal }
        );
        if (controller.signal.aborted) return;
        setIsAuthenticated(true);
        setUser(response.data.user);
      } catch {
        if (controller.signal.aborted) return;
        setIsAuthenticated(false);
        setUser({});
      } finally {
        if (!controller.signal.aborted) setCheckingSession(false);
      }
    };
    fetchUser();
    return () => controller.abort();
  }, [isAuthenticated, setIsAuthenticated, setUser]);

  return (
    <>
      {!isConsultationPage && <Navbar />}
      <Routes>
        <Route path='/' element={<Home />} />
        <Route path='/appointment' element={<Appointment />} />
        <Route path='/online' element={<Online />} />
        <Route path='/consultation/:id' element={
          <Suspense fallback={<div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh' }}>Loading...</div>}>
            {checkingSession ? <p role="status">Checking your session...</p> :
              isAuthenticated ? <ConsultationRoom /> : <Navigate to="/login" replace />}
          </Suspense>
        } />
        <Route path='/register' element={<Register />} />
        <Route path='/login' element={<Login />} />
      </Routes>
      {!isConsultationPage && <Footer />}
      <ToastContainer position="top-center" />
    </>
  );
};


const App = () => {
  return (
    <Router>
      <AppLayout />
    </Router>
  );
};

export default App


