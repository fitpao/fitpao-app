// the offline page: try again on the button, and by itself when the phone is back online
document.getElementById("retry").addEventListener("click", function () { location.reload(); });
addEventListener("online", function () { location.reload(); });
