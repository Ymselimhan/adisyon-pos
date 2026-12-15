import React, { useState, useEffect } from 'react';
import { useLanguage } from '../contexts/LanguageContext';

const CalculatorModal = ({ isOpen, onClose }) => {
    const [display, setDisplay] = useState('0');
    const [firstOperand, setFirstOperand] = useState(null);
    const [operator, setOperator] = useState(null);
    const [waitingForSecondOperand, setWaitingForSecondOperand] = useState(false);

    const { t } = useLanguage();

    // Klavye Desteği
    useEffect(() => {
        if (!isOpen) return;

        const handleKeyDown = (event) => {
            const { key } = event;

            if (/\d/.test(key)) {
                event.preventDefault();
                inputDigit(parseInt(key, 10));
            } else if (key === '.') {
                event.preventDefault();
                inputDot();
            } else if (key === '+' || key === '-' || key === '*' || key === '/') {
                event.preventDefault();
                performOperation(key);
            } else if (key === 'Enter' || key === '=') {
                event.preventDefault();
                performOperation('=');
            } else if (key === 'Backspace' || key === 'Delete' || key === 'c' || key === 'C') {
                event.preventDefault();
                clear();
            } else if (key === 'Escape') {
                event.preventDefault();
                onClose();
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [isOpen, display, firstOperand, operator, waitingForSecondOperand]); // State değiştikçe listener yenilenir

    if (!isOpen) return null;

    const inputDigit = (digit) => {
        if (waitingForSecondOperand) {
            setDisplay(String(digit));
            setWaitingForSecondOperand(false);
        } else {
            setDisplay(display === '0' ? String(digit) : display + digit);
        }
    };

    const inputDot = () => {
        if (!display.includes('.')) {
            setDisplay(display + '.');
            setWaitingForSecondOperand(false);
        }
    };

    const clear = () => {
        setDisplay('0');
        setFirstOperand(null);
        setOperator(null);
        setWaitingForSecondOperand(false);
    };

    const performOperation = (nextOperator) => {
        const inputValue = parseFloat(display);

        if (firstOperand === null) {
            setFirstOperand(inputValue);
        } else if (operator) {
            const result = calculate(firstOperand, inputValue, operator);
            setDisplay(String(result));
            setFirstOperand(result);
        }

        setWaitingForSecondOperand(true);
        setOperator(nextOperator);
    };

    const calculate = (first, second, op) => {
        switch (op) {
            case '+': return first + second;
            case '-': return first - second;
            case '*': return first * second;
            case '/': return first / second;
            default: return second;
        }
    };



    return (
        <div style={{
            position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
            background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 3000
        }} onClick={onClose}>
            <div style={{ background: 'var(--bg-card)', padding: '20px', borderRadius: '10px', width: '300px', boxShadow: '0 4px 10px rgba(0,0,0,0.3)' }} onClick={e => e.stopPropagation()}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '10px' }}>
                    <h3 style={{ margin: 0 }}>Hesap Makinesi</h3>
                    <button onClick={onClose} style={{ background: 'none', border: 'none', fontSize: '1.2rem', cursor: 'pointer', color: 'var(--text-primary)' }}>&times;</button>
                </div>

                <div style={{
                    background: 'var(--bg-primary)', color: 'var(--text-primary)',
                    padding: '15px', borderRadius: '5px', textAlign: 'right', fontSize: '2rem', marginBottom: '15px', overflow: 'hidden'
                }}>
                    {display}
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '10px' }}>
                    <button onClick={clear} style={btnStyle('light')}>C</button>
                    <button onClick={() => performOperation('/')} style={btnStyle('accent')}>÷</button>
                    <button onClick={() => performOperation('*')} style={btnStyle('accent')}>×</button>
                    <button onClick={() => performOperation('-')} style={btnStyle('accent')}>-</button>

                    <button onClick={() => inputDigit(7)} style={btnStyle()}>7</button>
                    <button onClick={() => inputDigit(8)} style={btnStyle()}>8</button>
                    <button onClick={() => inputDigit(9)} style={btnStyle()}>9</button>
                    <button onClick={() => performOperation('+')} style={btnStyle('accent')}>+</button>

                    <button onClick={() => inputDigit(4)} style={btnStyle()}>4</button>
                    <button onClick={() => inputDigit(5)} style={btnStyle()}>5</button>
                    <button onClick={() => inputDigit(6)} style={btnStyle()}>6</button>
                    <button onClick={() => performOperation('=')} style={{ ...btnStyle('success'), gridRow: 'span 2' }}>=</button>

                    <button onClick={() => inputDigit(1)} style={btnStyle()}>1</button>
                    <button onClick={() => inputDigit(2)} style={btnStyle()}>2</button>
                    <button onClick={() => inputDigit(3)} style={btnStyle()}>3</button>

                    <button onClick={() => inputDigit(0)} style={{ ...btnStyle(), gridColumn: 'span 2' }}>0</button>
                    <button onClick={inputDot} style={btnStyle()}>.</button>
                </div>
            </div>
        </div >
    );
}

const btnStyle = (type = 'default') => {
    let bg = 'var(--bg-primary)';
    let color = 'var(--text-primary)';

    if (type === 'accent') {
        bg = 'var(--accent-color)';
        color = 'black';
    } else if (type === 'success') {
        bg = 'var(--success-color)';
        color = 'white';
    } else if (type === 'light') {
        bg = 'var(--text-muted)';
        color = 'white';
    }

    return {
        padding: '15px',
        fontSize: '1.2rem',
        border: 'none',
        borderRadius: '5px',
        cursor: 'pointer',
        background: bg,
        color: color,
        fontWeight: 'bold'
    };
};

export default React.memo(CalculatorModal);
