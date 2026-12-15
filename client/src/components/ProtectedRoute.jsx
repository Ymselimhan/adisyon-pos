import { Navigate } from 'react-router-dom';

const ProtectedRoute = ({ children, allowedRoles }) => {
    const userString = localStorage.getItem('currentUser');
    const token = localStorage.getItem('token');

    const user = userString ? JSON.parse(userString) : null;

    if (!user || !token) {
        return <Navigate to="/" replace />;
    }

    if (allowedRoles && !allowedRoles.includes(user.role) && user.role !== 'root') {
        return <Navigate to="/" replace />;
    }

    return children;
};

export default ProtectedRoute;
