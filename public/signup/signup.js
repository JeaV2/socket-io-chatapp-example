async function signUp(e) {
    e.preventDefault();
    const username = document.getElementById('username').value;
    const password = document.getElementById('password').value;
    const errorDiv = document.getElementById('error-container');
    
    const response = await fetch('/api/signup/', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({ username, password })
    });
    if (response.status === 201) {
        window.location.href = '../';
    }
    else {
        const result = await response.json();
        errorDiv.innerHTML = `
        <div class="alert alert-danger" role="alert">
            ${result.error}
        </div>
        `;
    }
}

document.getElementById('signup-form').addEventListener('submit', signUp);